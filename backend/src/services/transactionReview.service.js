import mongoose from "mongoose";
import Transaction from "../models/Transaction.model.js";
import Wallet from "../models/Wallet.model.js";
import { TransactionError } from "./transaction.service.js";
import { getBalanceAnchor, calculateBalanceFromAnchor } from "./balance.service.js";
import { indianDayBounds } from "../utils/statementIngestion.util.js";
import { acceptanceBlocker, sortedTransferLegs, candidateMatchesActivity, isResolutionReplay } from "../utils/transactionReview.util.js";

const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
const fail = (message, status = 400) => { throw new TransactionError(message, status); };
const id = value => String(value);
const querySession = (query, session) => session ? query.session(session) : query;
const transactionOptions = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" };

function validateIds(userId, transactionId) {
    if (!validId(id(userId)) || !validId(transactionId)) fail("Invalid transaction ID.");
}

// Always return a transfer's complete two-leg activity in debit/credit order.
// A partial transfer can never be reviewed as if it were a single debit.
async function loadActivity(userId, transactionId, session = null) {
    const tx = await querySession(Transaction.findOne({ _id: transactionId, userId }), session).lean();
    if (!tx) fail("Transaction not found.", 404);
    if (tx.type !== "transfer" && !tx.transferGroupId) return [tx];
    if (!tx.transferGroupId) fail("Incomplete transfer cannot be reviewed.", 409);
    const rows = await querySession(Transaction.find({ userId, transferGroupId: tx.transferGroupId }), session).lean();
    const activity = sortedTransferLegs(rows);
    if (!activity) fail("Inconsistent transfer cannot be reviewed.", 409);
    return activity;
}

function publicTransaction(tx) {
    const { _id, walletId, relatedWalletId, transferGroupId, amountPaise, currency, direction, type, category,
        description, merchant, date, datePrecision, source, reviewStatus, reviewReason, reviewResolution } = tx;
    return { _id, walletId, relatedWalletId, transferGroupId, amountPaise, currency, direction, type, category,
        description, merchant, date, datePrecision, source, reviewStatus, reviewReason, reviewResolution };
}

async function findCandidates(userId, activity, session = null) {
    const first = activity[0];
    const { start, end } = indianDayBounds(new Date(first.date));
    const signals = [{ date: { $gte: start, $lte: end } }];
    if (first.fingerprint) signals.push({ fingerprint: first.fingerprint });
    if (first.referenceId) signals.push({ referenceId: first.referenceId });
    const rows = await querySession(Transaction.find({
        userId, walletId: first.walletId, amountPaise: first.amountPaise,
        currency: first.currency, direction: first.direction, reviewStatus: "ACCEPTED",
        _id: { $ne: first._id }, $or: signals,
        ...(activity.length === 2 ? { type: "transfer", transferGroupId: { $type: "string" } } : {})
    }).sort({ date: -1, _id: -1 }).limit(40), session).lean();

    let groups = new Map();
    if (activity.length === 2 && rows.length) {
        const groupRows = await querySession(Transaction.find({
            userId, transferGroupId: { $in: rows.map(r => r.transferGroupId) }
        }), session).lean();
        for (const row of groupRows) {
            const list = groups.get(row.transferGroupId) || [];
            list.push(row);
            groups.set(row.transferGroupId, list);
        }
    }
    const candidates = [];
    for (const row of rows) {
        const canonical = activity.length === 1 ? [row] : sortedTransferLegs(groups.get(row.transferGroupId) || []);
        if (canonical && candidateMatchesActivity(activity, canonical)) {
            candidates.push({ candidateId: canonical[0]._id, transactions: canonical.map(publicTransaction) });
        }
    }
    return candidates;
}

function blockersFor(activity, wallets) {
    return activity.flatMap(tx => {
        const wallet = wallets.get(id(tx.walletId));
        const message = wallet ? acceptanceBlocker(tx, getBalanceAnchor(wallet)) : "Associated wallet not found.";
        return message ? [{ transactionId: tx._id, walletId: tx.walletId, message }] : [];
    });
}

export async function getTransactionReview({ userId, transactionId }) {
    validateIds(userId, transactionId);
    const activity = await loadActivity(userId, transactionId);
    const wallets = await Wallet.find({ userId, _id: { $in: activity.map(tx => tx.walletId) } }).lean();
    const pending = activity.every(tx => tx.reviewStatus === "NEEDS_REVIEW");
    const blockers = blockersFor(activity, new Map(wallets.map(w => [id(w._id), w])));
    return {
        transactions: activity.map(publicTransaction),
        pending,
        canAccept: pending && blockers.length === 0,
        blockers,
        candidates: pending ? await findCandidates(userId, activity) : [],
        candidateLimit: 40
    };
}

export async function resolveTransactionReview({ userId, transactionId, input }) {
    validateIds(userId, transactionId);
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["decision", "candidateId"].includes(key))) fail("Invalid review payload.");
    const { decision, candidateId } = input;
    if (!["ACCEPT", "MARK_DUPLICATE"].includes(decision)) fail("Invalid review decision.");
    if (decision === "MARK_DUPLICATE" && !validId(candidateId)) fail("Select an existing accepted transaction.");
    if (decision === "ACCEPT" && candidateId !== undefined) fail("ACCEPT does not take a candidate ID.");
    const normalizedCandidateId = candidateId?.toLowerCase();
    const session = await mongoose.startSession();

    try {
        return await session.withTransaction(async () => {
            const activity = await loadActivity(userId, transactionId, session);

            // Retry after an unknown commit result is safe, including transfer legs.
            if (isResolutionReplay(activity, decision, normalizedCandidateId)) {
                return { replay: true, transactions: activity.map(publicTransaction) };
            }
            if (!activity.every(tx => tx.reviewStatus === "NEEDS_REVIEW")) {
                fail("Review has already been resolved or is inconsistent. Refresh history.", 409);
            }

            // Lock wallets in the same sorted order as the transfer engine.
            // Archived accounts can still have their history reviewed.
            const wallets = new Map();
            const walletIds = [...new Set(activity.map(tx => id(tx.walletId)))].sort();
            for (const walletId of walletIds) {
                const wallet = await Wallet.findOneAndUpdate(
                    { _id: walletId, userId },
                    { $inc: { __v: 1 } },
                    { new: true, session }
                );
                if (!wallet) fail("Associated wallet not found.", 404);
                wallets.set(walletId, wallet);
            }

            let canonical = [];
            if (decision === "ACCEPT") {
                const blockers = blockersFor(activity, wallets);
                if (blockers.length) fail(blockers[0].message, 409);
            } else {
                // Re-check the actual candidate, not a client-supplied match score.
                // A single imported row may duplicate an accepted transfer leg;
                // an entire pending transfer requires an accepted two-leg transfer.
                if (activity.length === 1) {
                    const row = await Transaction.findOne({ _id: normalizedCandidateId, userId }).session(session).lean();
                    canonical = row ? [row] : [];
                } else {
                    canonical = await loadActivity(userId, normalizedCandidateId, session);
                    if (id(canonical[0]._id) !== normalizedCandidateId) fail("Select the transfer's displayed candidate ID.");
                }
                if (!candidateMatchesActivity(activity, canonical)) fail("Selected transaction is not an eligible accepted match.", 409);
            }

            const status = decision === "ACCEPT" ? "ACCEPTED" : "DUPLICATE";
            const resolvedAt = new Date();
            const resolved = [];
            for (const [index, tx] of activity.entries()) {
                const updated = await Transaction.findOneAndUpdate(
                    { _id: tx._id, userId, reviewStatus: "NEEDS_REVIEW" },
                    { $set: { reviewStatus: status, reviewResolution: {
                        decision, resolvedAt, duplicateOf: canonical[index]?._id ?? null
                    } } },
                    { new: true, session, runValidators: true }
                ).lean();
                if (!updated) fail("Review changed concurrently. Refresh history.", 409);
                resolved.push(updated);
            }

            // Only the accepted ledger contributes to deltas. A rejected duplicate
            // never contributed, so marking it does not subtract money again.
            if (decision === "ACCEPT") {
                for (const wallet of wallets.values()) {
                    const anchor = getBalanceAnchor(wallet);
                    const accepted = anchor ? await Transaction.find({
                        userId, walletId: wallet._id, reviewStatus: "ACCEPTED",
                        $or: [{datePrecision:"DATETIME"},{datePrecision:"DATE",source:"SMS"}], date: { $gt: anchor.asOf }
                    }).select("amountPaise direction date datePrecision reviewStatus source")
                        .sort({ date: 1, _id: 1 }).session(session).lean() : [];
                    wallet.set(calculateBalanceFromAnchor({ wallet, transactions: accepted }));
                    await wallet.save({ session });
                }
            }

            return { replay: false, transactions: resolved.map(publicTransaction) };
        }, transactionOptions);
    } finally {
        await session.endSession();
    }
}
