import mongoose from "mongoose";
import Wallet from "../models/Wallet.model.js";
import Transaction from "../models/Transaction.model.js";
import StatementImport from "../models/StatementImport.model.js";
import { resolveDiscoveredAccount } from "./accountDiscovery.service.js";
import { normalizeAccountEvidence, generateAccountIdentityKey } from "../utils/accountIdentity.util.js";
import { generateDeduplicationKey, generateTransactionFingerprint } from "../utils/hash.util.js";
import { autoCategorizeTransaction } from "./categorisation.service.js";
import { getBalanceAnchor, calculateBalanceFromAnchor } from "./balance.service.js";
import {
    normalizeBatchId, normalizeRows, normalizeSnapshot, batchDigest,
    snapshotPlan, timestampReviewReason, indianDayBounds
} from "../utils/statementIngestion.util.js";

const isId = value => /^[a-f0-9]{24}$/i.test(String(value));

function sameRow(existing, row) {
    return existing.amountPaise === row.amountPaise &&
        existing.direction === row.direction &&
        existing.type === row.type &&
        existing.description === row.description &&
        (existing.merchant ?? null) === row.merchant &&
        (existing.referenceId ?? null) === row.referenceId &&
        existing.datePrecision === row.datePrecision &&
        new Date(existing.date).toISOString() === row.date;
}

async function possibleDuplicate({ userId, walletId, row, fingerprint, session }) {
    const date = new Date(row.date);
    const { start, end } = indianDayBounds(date);

    // An exact fingerprint or matching reference is only a candidate.
    // Date-only rows check same-day matching amount/direction because the
    // timestamp lacks the precision of manually recorded or SMS entries.
    const signals = [
        { fingerprint },
        {
            date: { $gte: start, $lte: end },
            ...(row.datePrecision === "DATETIME" ? { datePrecision: "DATE" } : {})
        }
    ];
    if (row.referenceId) signals.push({ referenceId: row.referenceId });

    return Boolean(await Transaction.exists({
        userId, walletId, amountPaise: row.amountPaise,
        direction: row.direction, reviewStatus: { $ne: "DUPLICATE" }, $or: signals
    }).session(session));
}

function result(batch) {
    return {
        batchId: batch.batchId,
        status: batch.status,
        walletId: batch.walletId ? String(batch.walletId) : null,
        accountReview: batch.accountReview ?? null,
        summary: batch.summary ?? null
    };
}

// Internal only. The authenticated import adapter must validate its source,
// normalize statement records, and provide a reliable account ID and stable
// row identifiers. The caller must never pass the HTTP request body directly.
export async function processStatementBatch({
    userId, batchId, evidence, rows, closingBalance = null, decision = null, session
}) {
    if (!session?.inTransaction()) throw new Error("Active database transaction required.");
    if (!isId(userId)) throw new Error("Invalid user ID.");
    userId = String(userId).toLowerCase();
    batchId = normalizeBatchId(batchId);

    const account = normalizeAccountEvidence(evidence);
    if (account.source !== "STATEMENT") throw new Error("Only statement ingestion is enabled.");
    const normalizedRows = normalizeRows(rows);
    const snapshot = normalizeSnapshot(closingBalance, normalizedRows);

    // Discard raw stable ID from anything persisted or returned.
    const { stableAccountId, ...safeAccount } = account;
    const identityKey = generateAccountIdentityKey(userId, account);
    const safeEvidence = { ...safeAccount, identityKey };
    const payloadDigest = batchDigest({ account: safeEvidence, rows: normalizedRows, snapshot });

    let batch = await StatementImport.findOne({ userId, batchId }).session(session);
    if (batch && batch.payloadDigest !== payloadDigest) {
        throw new Error("Import batch ID already used with different data.");
    }
    if (batch?.status === "COMPLETED") return { ...result(batch), duplicateBatch: true };

    // Discovery and wallet locks are acquired within the same transaction.
    const discovery = await resolveDiscoveredAccount({
        userId, evidence, decision, session
    });

    if (!batch) {
        batch = new StatementImport({
            userId, batchId, payloadDigest,
            accountEvidence: safeEvidence,
            snapshot,
            status: "ACCOUNT_REVIEW"
        });
    }

    if (discovery.status === "REVIEW_REQUIRED") {
        batch.status = "ACCOUNT_REVIEW";
        batch.pendingRows = normalizedRows;
        batch.accountReview = discovery;
        await batch.save({ session });

        // No transactions or balance modifications for unresolved accounts.
        return { ...result(batch), duplicateBatch: false };
    }

    // Serialize financial updates against single entries and transfers.
    const wallet = await Wallet.findOneAndUpdate(
        { _id: discovery.walletId, userId, isActive: true },
        { $inc: { __v: 1 } },
        { new: true, session }
    );
    if (!wallet) throw new Error("Active wallet not found.");

    // Take the latest reliable anchor, ignoring an older closing snapshot.
    const plan = snapshotPlan(wallet, getBalanceAnchor(wallet), snapshot);
    wallet.set(plan.updates);
    const anchor = getBalanceAnchor(wallet);

    const summary = {
        received: normalizedRows.length,
        inserted: 0,
        accepted: 0,
        needsReview: 0,
        duplicates: 0,
        snapshotStatus: plan.status
    };

    for (const row of normalizedRows) {
        const deduplicationKey = generateDeduplicationKey({
            walletId: wallet._id,
            source: "STATEMENT",
            sourceNamespace: account.sourceNamespace,
            sourceRecordId: row.sourceRecordId
        });

        const existing = await Transaction.findOne({ userId, deduplicationKey }).session(session);
        if (existing) {
            if (!sameRow(existing, row)) throw new Error("Statement row ID conflicts with existing transaction data.");
            summary.duplicates++;
            continue;
        }

        const fingerprint = generateTransactionFingerprint({
            walletId: wallet._id, date: row.date, amountPaise: row.amountPaise,
            direction: row.direction, description: row.description
        });

        const duplicate = await possibleDuplicate({
            userId, walletId: wallet._id, row, fingerprint, session
        });

        const reviewReason = duplicate ? "POTENTIAL_DUPLICATE" : timestampReviewReason(row, anchor);
        const transaction = new Transaction({
            ...row,
            userId,
            walletId: wallet._id,
            currency: "INR",
            source: "STATEMENT",
            sourceNamespace: account.sourceNamespace,
            date: new Date(row.date),
            category: row.category || autoCategorizeTransaction(row.description, row.merchant || ""),
            deduplicationKey,
            fingerprint,
            reviewStatus: reviewReason ? "NEEDS_REVIEW" : "ACCEPTED",
            reviewReason
        });
        await transaction.save({ session });

        summary.inserted++;
        if (reviewReason) summary.needsReview++;
        else summary.accepted++;
    }

    // Reconcile using the same logic as 6.2 and 6.3, once per batch.
    let accepted = [];
    if (anchor) {
        accepted = await Transaction.find({
            userId, walletId: wallet._id, reviewStatus: "ACCEPTED",
            datePrecision: "DATETIME", date: { $gt: anchor.asOf }
        }).select("amountPaise direction date datePrecision reviewStatus")
            .sort({ date: 1, _id: 1 }).session(session).lean();
    }
    wallet.set(calculateBalanceFromAnchor({ wallet, transactions: accepted }));
    wallet.lastSyncedAt = new Date();
    await wallet.save({ session });

    // Successful ledger rows remain in Transaction only; pending account rows
    // are removed to avoid storing the same transaction information twice.
    batch.walletId = wallet._id;
    batch.status = "COMPLETED";
    batch.pendingRows = undefined;
    batch.accountReview = null;
    batch.summary = {
        ...summary,
        curBalancePaise: wallet.curBalancePaise,
        balanceStatus: wallet.balanceStatus,
        balanceAsOf: wallet.balanceAsOf
    };
    await batch.save({ session });
    return { ...result(batch), duplicateBatch: false };
}

export async function ingestStatementBatch(input) {
    const session = await mongoose.startSession();
    let response;
    try {
        await session.withTransaction(async () => {
            response = await processStatementBatch({ ...input, session });
        }, {
            readPreference: "primary",
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        });
        return response;
    } finally {
        await session.endSession();
    }
}

