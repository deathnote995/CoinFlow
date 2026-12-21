import mongoose from "mongoose";
import User from "../models/User.model.js";
import Wallet from "../models/Wallet.model.js";
import AccountSourceIdentity from "../models/AccountSourceIdentity.model.js";
import {
    normalizeAccountEvidence,
    generateAccountIdentityKey,
    isAccountCandidate
} from "../utils/accountIdentity.util.js";

const isId = value => /^[a-f0-9]{24}$/i.test(String(value));
const summarize = wallet => ({
    walletId: String(wallet._id),
    accName: wallet.accName,
    accType: wallet.accType,
    institutionCode: wallet.institutionCode,
    accountLast4: wallet.accountLast4,
    isActive: wallet.isActive
});

const review = (reason, candidates = []) => ({
    status: "REVIEW_REQUIRED",
    reason,
    candidates: candidates.map(summarize)
});

// This is an internal service. Only an authenticated, authorized import
// adapter may call it. "decision" must reflect a real user confirmation.
export async function resolveDiscoveredAccount({
    userId, evidence, decision = null, session
}) {
    if (!session?.inTransaction()) throw new Error("An active database transaction is required.");
    if (!isId(userId)) throw new Error("Invalid user ID.");

    // Canonicalize IDs so the HMAC stays stable.
    const ownerId = String(userId).toLowerCase();
    const account = normalizeAccountEvidence(evidence);
    const identityKey = generateAccountIdentityKey(ownerId, account);

    if (decision && !["LINK", "CREATE"].includes(decision.action)) {
        throw new Error("Invalid discovery decision.");
    }
    if (decision?.action === "LINK" && !isId(decision.walletId)) {
        throw new Error("Invalid selected wallet.");
    }

    // Serialize account discovery for this user, including simultaneous
    // imports containing distinct source identities. Do not touch passwords.
    const owner = await User.findOneAndUpdate(
        { _id: ownerId },
        { $inc: { __v: 1 } },
        { new: true, session }
    ).select("_id");

    if (!owner) throw new Error("User not found.");

    // 1. Look for an existing reliable identity binding.
    if (identityKey) {
        const existing = await AccountSourceIdentity.findOne({
            userId: ownerId, identityKey
        }).session(session);

        if (existing) {
            const wallet = await Wallet.findOne({
                _id: existing.walletId, userId: ownerId
            }).session(session);

            if (!wallet) throw new Error("Account identity refers to a missing wallet.");
            if (decision?.action === "LINK" &&
                String(wallet._id) !== String(decision.walletId).toLowerCase()) {
                throw new Error("Account identity is already linked to a different wallet.");
            }
            if (!isAccountCandidate(wallet, account)) {
                return review("IDENTITY_METADATA_CONFLICT", [wallet]);
            }
            if (!wallet.isActive) return review("ARCHIVED_ACCOUNT", [wallet]);
            return { status: "MATCHED", ...summarize(wallet) };
        }
    }

    // 2. Find possible matches, including archived and incomplete wallets.
    const wallets = await Wallet.find({ userId: ownerId }).session(session);
    const candidates = wallets.filter(wallet => isAccountCandidate(wallet, account));

    // A masked SMS can suggest accounts, never establish a permanent binding.
    if (!identityKey) return review("WEAK_ACCOUNT_IDENTITY", candidates);

    // 3. Respect a previous explicit user decision, if present.
    let wallet;
    let status;

    if (decision?.action === "LINK") {
        wallet = candidates.find(w => String(w._id) === String(decision.walletId).toLowerCase());
        if (!wallet || !wallet.isActive) {
            throw new Error("Selected wallet is not an eligible active account.");
        }
        // Fill gaps only; never overwrite contradictory metadata or balance.
        const updated = await Wallet.findOneAndUpdate(
            { _id: wallet._id, userId: ownerId, isActive: true },
            { $set: {
                institutionCode: wallet.institutionCode || account.institutionCode,
                institutionName: wallet.institutionName || account.institutionName,
                accountLast4: wallet.accountLast4 || account.accountLast4,
                identityStatus: "CONFIRMED"
            }},
            { new: true, runValidators: true, session }
        );
        if (!updated) throw new Error("Selected account is no longer active.");
        wallet = updated;
        status = "LINKED";
    } else {
        if (!decision && candidates.length) {
            return review("POSSIBLE_EXISTING_ACCOUNT", candidates);
        }

        // 4. A stable identity with no candidates (or explicit CREATE) can
        // create a new account. No balance has been established yet.
        wallet = new Wallet({
            userId: ownerId,
            accName: `${account.institutionName} ${account.accType} •${account.accountLast4}`,
            accType: account.accType,
            institutionCode: account.institutionCode,
            institutionName: account.institutionName,
            accountLast4: account.accountLast4,
            identityStatus: "CONFIRMED",
            discoverySource: account.source,
            currency: "INR",
            openingBalancePaise: null,
            openingBalanceAsOf: null,
            curBalancePaise: null,
            reportedBalancePaise: null,
            reportedBalanceAsOf: null,
            balanceStatus: "UNKNOWN",
            balanceAsOf: null,
            isActive: true
        });
        await wallet.save({ session });
        status = "CREATED";
    }

    // 5. Store the stable source binding atomically with the wallet.
    const binding = new AccountSourceIdentity({
        userId: ownerId,
        walletId: wallet._id,
        source: account.source,
        sourceNamespace: account.sourceNamespace,
        identityKey
    });
    await binding.save({ session });

    return { status, ...summarize(wallet) };
}

// Use this wrapper for a standalone discovery operation. Future bulk
// ingestion can call resolveDiscoveredAccount inside its larger transaction.
export async function discoverAccount({ userId, evidence, decision = null }) {
    const session = await mongoose.startSession();
    let result;
    try {
        await session.withTransaction(async () => {
            result = await resolveDiscoveredAccount({
                userId, evidence, decision, session
            });
        }, {
            readPreference: "primary",
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        });
        return result;
    } finally {
        await session.endSession();
    }
}
