// Run in the backend directory with a DEVELOPMENT MongoDB URI.
// All fixture documents are created in one transaction that is always aborted.
// Schema indexes are initialized before the transaction.
import mongoose from "mongoose";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import User from "../src/models/User.model.js";
import Wallet from "../src/models/Wallet.model.js";
import AccountSourceIdentity from "../src/models/AccountSourceIdentity.model.js";
import { resolveDiscoveredAccount } from "../src/services/accountDiscovery.service.js";

if (!process.env.MONGO_URI || process.env.NODE_ENV === "production") {
    throw new Error("Use a development MongoDB URI and non-production NODE_ENV.");
}

const pass = message => console.log("PASS:", message);
let session;
let userIds = [];
try {
    await mongoose.connect(process.env.MONGO_URI);
    await AccountSourceIdentity.createIndexes();
    session = await mongoose.startSession();
    session.startTransaction();

    const fixtureUser = async () => {
        const user = new User({
            name: "Discovery test",
            email: `discovery-${randomUUID()}@example.invalid`,
            password: `Aa1!${randomUUID()}`,
            isEmailVerified: true
        });
        await user.save({ session });
        userIds.push(user._id);
        return user._id;
    };

    const userId = await fixtureUser();
    const secondUserId = await fixtureUser();

    const evidence = {
        source: "STATEMENT",
        sourceNamespace: "synthetic-sbi-statement",
        stableAccountId: "synthetic-account-4821",
        accType: "Savings",
        institutionCode: "SBI",
        institutionName: "State Bank of India",
        accountLast4: "4821"
    };

    const resolve = (input, decision = null, ownerId = userId) =>
        resolveDiscoveredAccount({ userId: ownerId, evidence: input, decision, session });

    const created = await resolve(evidence);
    assert.equal(created.status, "CREATED");
    const wallet = await Wallet.findById(created.walletId).session(session);
    assert.equal(wallet.curBalancePaise, null);
    assert.equal(wallet.balanceStatus, "UNKNOWN");
    pass("new wallet created with unknown balance");

    const same = await resolve(evidence);
    assert.equal(same.status, "MATCHED");
    assert.equal(same.walletId, created.walletId);
    pass("same statement account reuses the wallet");

    const sms = await resolve({ ...evidence, source: "SMS" });
    assert.equal(sms.status, "REVIEW_REQUIRED");
    assert.equal(sms.candidates.length, 1);
    pass("masked SMS suggests a wallet without silently assigning it");

    const secondAccount = { ...evidence, stableAccountId: "another-account-4821" };
    const review = await resolve(secondAccount);
    assert.equal(review.status, "REVIEW_REQUIRED");
    assert.equal(review.reason, "POSSIBLE_EXISTING_ACCOUNT");
    pass("distinct stable account with same mask requires confirmation");

    const second = await resolve(secondAccount, { action: "CREATE" });
    assert.equal(second.status, "CREATED");
    assert.notEqual(second.walletId, created.walletId);
    pass("confirmed CREATE keeps two same-mask accounts separate");

    const ambiguousSms = await resolve({ ...evidence, source: "SMS" });
    assert.equal(ambiguousSms.candidates.length, 2);
    pass("SMS with two candidates remains ambiguous");

    const alternateSource = { ...evidence, sourceNamespace: "other-statement-parser" };
    const linked = await resolve(alternateSource, { action: "LINK", walletId: created.walletId });
    assert.equal(linked.status, "LINKED");
    assert.equal(linked.walletId, created.walletId);
    pass("explicit LINK attaches a distinct source identity to an existing wallet");

    await assert.rejects(
        () => resolve({ ...evidence, sourceNamespace: "foreign-test" },
            { action: "LINK", walletId: created.walletId }, secondUserId),
        /eligible/
    );
    const otherUser = await resolve(evidence, null, secondUserId);
    assert.equal(otherUser.status, "CREATED");
    assert.notEqual(otherUser.walletId, created.walletId);
    pass("wallets and identity bindings isolated between users");

    await Wallet.updateOne({ _id: created.walletId, userId },
        { $set: { isActive: false } }, { session });
    const archived = await resolve(evidence);
    assert.equal(archived.status, "REVIEW_REQUIRED");
    assert.equal(archived.reason, "ARCHIVED_ACCOUNT");
    pass("archived wallet is not silently restored or replaced");

    assert.equal(await Wallet.countDocuments({ userId }).session(session), 2);
    assert.equal(await AccountSourceIdentity.countDocuments({ userId }).session(session), 3);
    pass("only confirmed wallets and source bindings were created");

    await session.abortTransaction();
    assert.equal(await User.countDocuments({ _id: { $in: userIds } }), 0);
    assert.equal(await Wallet.countDocuments({ userId: { $in: userIds } }), 0);
    assert.equal(await AccountSourceIdentity.countDocuments({ userId: { $in: userIds } }), 0);
    pass("all fixture records rolled back");
    console.log("ALL ACCOUNT DISCOVERY INTEGRATION TESTS PASSED");
} catch (error) {
    // Only synthetic fixture data is used.
    console.error(error.name, error.message);
    process.exitCode = 1;
} finally {
    if (session?.inTransaction()) await session.abortTransaction();
    if (session) await session.endSession();
    await mongoose.disconnect();
}
