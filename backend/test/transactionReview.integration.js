// Development only; uses synthetic fixture owners/wallets, no email or HTTP server.
import mongoose from "mongoose";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Wallet from "../src/models/Wallet.model.js";
import Transaction from "../src/models/Transaction.model.js";
import { processTransaction, processTransfer } from "../src/services/transaction.service.js";
import { getTransactionReview, resolveTransactionReview } from "../src/services/transactionReview.service.js";

if (!process.env.MONGO_URI || process.env.NODE_ENV === "production" || process.env.COINFLOW_REVIEW_TEST !== "1") {
    throw new Error("Use a development database and set COINFLOW_REVIEW_TEST=1 explicitly.");
}
const userId = new mongoose.Types.ObjectId();
const otherId = new mongoose.Types.ObjectId();
const pass = message => console.log("PASS:", message);
const asId = value => String(value);
const balance = async walletId => (await Wallet.findOne({ _id: walletId, userId }).lean()).curBalancePaise;
const review = (transactionId, input, owner = userId) => resolveTransactionReview({ userId: owner, transactionId: asId(transactionId), input });
const detail = (transactionId, owner = userId) => getTransactionReview({ userId: owner, transactionId: asId(transactionId) });
const rejectStatus = (promise, status) => assert.rejects(promise, error => error.statusCode === status);
const expense = (walletId, extra = {}) => ({ walletId: asId(walletId), amountPaise: 10000, direction: "DEBIT",
    type: "expense", description: "Synthetic groceries", sourceRecordId: randomUUID(), date: "2025-01-02T10:00:00.000Z", ...extra });
const record = input => processTransaction({ userId, input });
try {
    await mongoose.connect(process.env.MONGO_URI);
    await Transaction.createIndexes();
    console.log("Synthetic fixture owner ID:", asId(userId));
    const [a, b] = await Wallet.create(["A", "B"].map(accName => ({
        userId, accName: "Review fixture " + accName, accType: "Savings", openingBalancePaise: 1000000,
        openingBalanceAsOf: new Date("2025-01-01T00:00:00Z"), curBalancePaise: 1000000,
        balanceAsOf: new Date("2025-01-01T00:00:00Z"), balanceStatus: "MANUAL"
    })));
    const original = await record(expense(a._id));
    const pendingInput = expense(a._id);
    const pending = await record(pendingInput);
    assert.equal(pending.needsReview, true);
    assert.equal(await balance(a._id), 990000);
    const pendingId = pending.transaction._id;
    const info = await detail(pendingId);
    assert.equal(info.canAccept, true);
    assert.equal(asId(info.candidates[0].candidateId), asId(original.transaction._id));
    await rejectStatus(detail(pendingId, otherId), 404);
    await rejectStatus(review(pendingId, { decision: "ACCEPT" }, otherId), 404);
    await rejectStatus(review(pendingId, { decision: "MARK_DUPLICATE", candidateId: asId(pendingId) }), 409);
    pass("pending transaction did not change balance; ownership and candidate checks work");

    const duplicateDecision = { decision: "MARK_DUPLICATE", candidateId: asId(original.transaction._id) };
    const duplicate = await review(pendingId, duplicateDecision);
    assert.equal(duplicate.transactions[0].reviewStatus, "DUPLICATE");
    assert.equal(await balance(a._id), 990000);
    assert.equal((await review(pendingId, duplicateDecision)).replay, true);
    await rejectStatus(review(pendingId, { decision: "ACCEPT" }), 409);
    const repeated = await record(pendingInput);
    assert.equal(repeated.duplicate, true);
    assert.equal(repeated.transaction.reviewStatus, "DUPLICATE");
    pass("duplicate kept for dedup replay; original balance unaffected; conflicting decision rejected");

    const separate = await record(expense(a._id));
    assert.equal(separate.needsReview, true);
    const accepts = await Promise.all([review(separate.transaction._id, { decision: "ACCEPT" }), review(separate.transaction._id, { decision: "ACCEPT" })]);
    assert.equal(accepts.filter(r => !r.replay).length, 1);
    assert.equal(await balance(a._id), 980000);
    pass("concurrent accepting requests apply one delta");

    const transferInput = () => ({
        fromWalletId: asId(a._id), toWalletId: asId(b._id), amountPaise: 20000,
        description: "Synthetic transfer", date: "2025-01-03T11:00:00.000Z", sourceRecordId: randomUUID()
    });
    const tr1 = await processTransfer({ userId, input: transferInput() });
    const tr2 = await processTransfer({ userId, input: transferInput() });
    assert.equal(tr2.needsReview, true);
    const target = tr2.transactions.find(tx => tx.direction === "CREDIT");
    const canonicalId = asId(tr1.transactions.find(tx => tx.direction === "DEBIT")._id);
    const trDetails = await detail(target._id);
    assert.equal(trDetails.transactions.length, 2);
    assert.equal(asId(trDetails.candidates[0].candidateId), canonicalId);
    await rejectStatus(review(target._id, { decision: "MARK_DUPLICATE", candidateId: asId(original.transaction._id) }), 409);
    const trDuplicate = await review(target._id, { decision: "MARK_DUPLICATE", candidateId: canonicalId });
    assert.ok(trDuplicate.transactions.every(tx => tx.reviewStatus === "DUPLICATE"));
    assert.equal(await balance(a._id), 960000);
    assert.equal(await balance(b._id), 1020000);
    const tr3 = await processTransfer({ userId, input: transferInput() });
    const resolved = await review(tr3.transactions[0]._id, { decision: "ACCEPT" });
    assert.ok(resolved.transactions.every(tx => tx.reviewStatus === "ACCEPTED"));
    assert.equal(await balance(a._id), 940000);
    assert.equal(await balance(b._id), 1040000);
    assert.equal(await balance(a._id) + await balance(b._id), 1980000);
    pass("duplicate and separate transfer reviews are atomic and conserve net worth");

    // Direct synthetic fixture mirrors an ingested DATE row pending review.
    const day = await Transaction.create({
        userId, walletId: a._id, amountPaise: 5000, direction: "DEBIT", type: "expense",
        description: "Synthetic date-only entry", source: "STATEMENT", date: new Date("2025-01-03T18:30:00Z"),
        datePrecision: "DATE", reviewStatus: "NEEDS_REVIEW", reviewReason: "AMBIGUOUS_TIMESTAMP"
    });
    assert.equal((await detail(day._id)).canAccept, false);
    await rejectStatus(review(day._id, { decision: "ACCEPT" }), 409);
    assert.equal((await Transaction.findById(day._id)).reviewStatus, "NEEDS_REVIEW");
    assert.equal(await balance(a._id), 940000);
    // Simulate a trusted closing snapshot covering the entire historical day.
    // Fixture only; production ingestion sets this via its own atomic path.
    await Wallet.updateOne({ _id: a._id, userId }, { $set: {
        reportedBalancePaise: 935000, reportedBalanceAsOf: new Date("2025-01-04T18:29:59.999Z"),
        curBalancePaise: 935000, balanceAsOf: new Date("2025-01-04T18:29:59.999Z"), balanceStatus: "REPORTED"
    } });
    assert.equal((await detail(day._id)).canAccept, true);
    await review(day._id, { decision: "ACCEPT" });
    assert.equal(await balance(a._id), 935000);
    const afterStatement = await record(expense(a._id, { amountPaise: 5000, date: "2025-01-04T12:00:00.000Z", description: "Different text" }));
    assert.equal(afterStatement.needsReview, true);
    pass("date-only entry never guesses time; snapshot-covered acceptance and reverse-order detection work");

    const atCutoff = await record(expense(a._id, { amountPaise: 100, date: "2025-01-04T18:29:59.999Z" }));
    assert.equal(atCutoff.needsReview, true);
    await rejectStatus(review(atCutoff.transaction._id, { decision: "ACCEPT" }), 409);
    pass("exact timestamp equal to anchor stays pending");

    const racePayload = () => expense(a._id, { amountPaise: 1000, description: "Synthetic competing review", date: "2025-01-05T10:00:00.000Z" });
    const raceOriginal = await record(racePayload());
    const racePending = await record(racePayload());
    const beforeRace = await balance(a._id);
    const outcomes = await Promise.allSettled([
        review(racePending.transaction._id, { decision: "ACCEPT" }),
        review(racePending.transaction._id, { decision: "MARK_DUPLICATE", candidateId: asId(raceOriginal.transaction._id) })
    ]);
    assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(outcomes.find(result => result.status === "rejected").reason.statusCode, 409);
    const finalRace = await Transaction.findById(racePending.transaction._id);
    assert.equal(await balance(a._id), beforeRace - (finalRace.reviewStatus === "ACCEPTED" ? 1000 : 0));
    pass("competing review decisions cannot both win");

    console.log("ALL TRANSACTION REVIEW INTEGRATION TESTS PASSED");
} finally {
    if (mongoose.connection.readyState === 1) {
        try {
            await Transaction.deleteMany({ userId });
            await Wallet.deleteMany({ userId });
        } finally { await mongoose.disconnect(); }
    }
}
