// DEVELOPMENT ONLY. Creates a uniquely named synthetic user, commits test
// imports, verifies atomic rollback, then deletes only that fixture user's data.
import mongoose from "mongoose";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import User from "../src/models/User.model.js";
import Wallet from "../src/models/Wallet.model.js";
import Transaction from "../src/models/Transaction.model.js";
import AccountSourceIdentity from "../src/models/AccountSourceIdentity.model.js";
import StatementImport from "../src/models/StatementImport.model.js";
import { ingestStatementBatch } from "../src/services/statementIngestion.service.js";
import { processTransaction } from "../src/services/transaction.service.js";

if (!process.env.MONGO_URI || process.env.NODE_ENV === "production") {
    throw new Error("Use a development MongoDB URI and non-production NODE_ENV.");
}

let userId;
const pass = message => console.log("PASS:", message);

try {
    await mongoose.connect(process.env.MONGO_URI);
    await AccountSourceIdentity.createIndexes();
    await StatementImport.createIndexes();
    await Transaction.createIndexes();

    const user = new User({
        name: "Statement integration fixture",
        email: `statement-${randomUUID()}@example.invalid`,
        password: `Aa1!${randomUUID()}`,
        isEmailVerified: true
    });
    // Record fixture ID before save so cleanup can be attempted on any failure.
    userId = user._id;
    await user.save();
    console.log("Synthetic fixture user ID:", String(userId));

    const evidence = {
        source: "STATEMENT",
        sourceNamespace: "synthetic-sbi-statement",
        stableAccountId: "synthetic-account-4821",
        accType: "Savings",
        institutionCode: "SBI",
        institutionName: "State Bank of India",
        accountLast4: "4821"
    };
    const r1 = {
        sourceRecordId: "row-1", amountPaise: 100000,
        description: "Synthetic salary", type: "income", direction: "CREDIT",
        datePrecision: "DATE", date: "2025-01-01"
    };
    const r2 = {
        sourceRecordId: "row-2", amountPaise: 20000,
        description: "Synthetic shopping", type: "expense", direction: "DEBIT",
        datePrecision: "DATE", date: "2025-01-02"
    };
    const closing = { amountPaise: 80000, asOf: "2025-01-02T18:29:59.999Z" };

    const input = (rows, extra = {}) => ({
        userId, evidence, rows, batchId: randomUUID(), ...extra
    });
    const initial = input([r1, r2], { closingBalance: closing });
    const first = await ingestStatementBatch(initial);
    const walletId = first.walletId;
    assert.equal(first.summary.accepted, 2);
    assert.equal(first.summary.curBalancePaise, 80000);
    assert.equal(first.summary.balanceStatus, "REPORTED");
    pass("first import creates wallet and establishes closing balance without double counting");

    const repeat = await ingestStatementBatch(initial);
    assert.equal(repeat.duplicateBatch, true);
    assert.equal(await Transaction.countDocuments({userId, walletId}), 2);
    const overlap = await ingestStatementBatch(input([r1, r2], { closingBalance: closing }));
    assert.equal(overlap.summary.duplicates, 2);
    assert.equal(overlap.summary.inserted, 0);
    assert.equal(overlap.summary.curBalancePaise, 80000);
    pass("same batch and overlapping batch do not create duplicate transactions");

    const later = {
        ...r2, sourceRecordId: "row-3", amountPaise: 10000,
        description: "Later debit", datePrecision: "DATETIME", date: "2025-01-03T10:00:00.000Z"
    };
    const late = await ingestStatementBatch(input([later]));
    assert.equal(late.summary.curBalancePaise, 70000);

    // Existing manual service remains the authoritative single-entry writer.
    await processTransaction({
        userId,
        input: {
            walletId, amountPaise: 5000, type: "expense", direction: "DEBIT",
            description: "Manual grocery expense",
            date: "2025-01-04T10:00:00.000Z", sourceRecordId: randomUUID()
        }
    });

    const possible = {
        ...later, sourceRecordId: "row-4", amountPaise: 5000,
        description: "Manual grocery expense", date: "2025-01-04T10:00:00.000Z"
    };
    const review = await ingestStatementBatch(input([possible]));
    assert.equal(review.summary.needsReview, 1);
    assert.equal(review.summary.curBalancePaise, 65000);
    pass("cross-source duplicate candidate retained; balance not deducted twice");

    const delayed = {
        ...later, sourceRecordId: "row-5", amountPaise: 2500,
        description: "Delayed debit", date: "2025-01-03T08:00:00.000Z"
    };
    const delayedResult = await ingestStatementBatch(input([delayed]));
    assert.equal(delayedResult.summary.curBalancePaise, 62500);
    pass("out-of-order exact-time transaction after anchor is applied");

    const newClosing = { amountPaise: 67500, asOf: "2025-01-03T18:29:59.999Z" };
    const reconcile = await ingestStatementBatch(input([later, delayed], { closingBalance: newClosing }));
    assert.equal(reconcile.summary.snapshotStatus, "APPLIED");
    assert.equal(reconcile.summary.duplicates, 2);
    assert.equal(reconcile.summary.curBalancePaise, 62500);
    const older = await ingestStatementBatch(input([r1, r2], { closingBalance: closing }));
    assert.equal(older.summary.snapshotStatus, "OLDER_IGNORED");
    assert.equal(older.summary.curBalancePaise, 62500);
    pass("new snapshot replays only later accepted entries; older snapshot ignored");

    await assert.rejects(() => ingestStatementBatch(input([later], {
        closingBalance: { ...newClosing, amountPaise: 67501 }
    })), /Conflicting reported balances/);
    pass("inconsistent closing snapshot rejected");

    const beforeCount = await Transaction.countDocuments({ userId, walletId });
    const invalidBatch = input([
        { ...later, sourceRecordId: "must-rollback", date: "2025-01-05T10:00:00.000Z" },
        { ...later, amountPaise: 10001 } // existing source ID, inconsistent amount
    ]);
    await assert.rejects(() => ingestStatementBatch(invalidBatch), /row ID conflicts/);
    assert.equal(await Transaction.countDocuments({ userId, walletId }), beforeCount);
    assert.equal(await StatementImport.countDocuments({ userId, batchId: invalidBatch.batchId }), 0);
    assert.equal((await Wallet.findById(walletId)).curBalancePaise, 62500);
    pass("conflicting row aborts complete import, including a prior successful insert");

    const dateOnlyAfter = {
        ...r2, sourceRecordId: "row-date-only", date: "2025-01-05"
    };
    const ambiguous = await ingestStatementBatch(input([dateOnlyAfter]));
    assert.equal(ambiguous.summary.needsReview, 1);
    assert.equal(ambiguous.summary.curBalancePaise, 62500);
    pass("date-only row after anchor remains for review");

    const pendingInput = input([r1], {
        evidence: { ...evidence, stableAccountId: "another-account-4821" }
    });
    const pending = await ingestStatementBatch(pendingInput);
    assert.equal(pending.status, "ACCOUNT_REVIEW");
    const savedPending = await StatementImport.findOne({userId, batchId: pendingInput.batchId});
    assert.equal(savedPending.pendingRows.length, 1);
    assert.equal(savedPending.walletId, null);
    assert.equal(savedPending.accountEvidence.stableAccountId, undefined);
    const confirmed = await ingestStatementBatch({ ...pendingInput, decision: { action: "CREATE" } });
    assert.equal(confirmed.status, "COMPLETED");
    assert.notEqual(confirmed.walletId, walletId);
    assert.equal(confirmed.summary.curBalancePaise, null);
    assert.equal((await StatementImport.findOne({userId, batchId: pendingInput.batchId})).pendingRows, undefined);
    pass("unresolved account retained and explicit confirmation resumes import without fake balance");

    const simultaneous = input([{
        ...later, sourceRecordId: "simultaneous-row", date: "2025-01-06T10:00:00.000Z",
        amountPaise: 2500
    }]);
    // Each call has its own independent database session.
    const settled = await Promise.allSettled([
        ingestStatementBatch(simultaneous), ingestStatementBatch(simultaneous)
    ]);
    for (const entry of settled) if (entry.status === "rejected") throw entry.reason;
    assert.equal(settled.filter(entry => entry.value.duplicateBatch).length, 1);
    assert.equal((await Wallet.findById(walletId)).curBalancePaise, 60000);
    pass("concurrent retries commit one batch and one debit");

    console.log("ALL STATEMENT INGESTION INTEGRATION TESTS PASSED");
} catch (error) {
    console.error(error.name, error.message);
    process.exitCode = 1;
} finally {
    // Only the freshly generated fixture ID is used for cleanup.
    if (userId) {
        try {
            for (const model of [StatementImport, Transaction, AccountSourceIdentity, Wallet]) {
                await model.deleteMany({ userId });
            }
            await User.deleteOne({ _id: userId });
            console.log("Synthetic fixture cleanup completed.");
        } catch (error) {
            console.error("Fixture cleanup failed. Check the printed synthetic user ID:", error.name);
            process.exitCode = 1;
        }
    }
    await mongoose.disconnect();
}
