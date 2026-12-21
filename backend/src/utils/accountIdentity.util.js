import { createHmac } from "node:crypto";

const BANK_TYPES = new Set(["BankAccount", "Savings", "Current", "Salary"]);
const SUPPORTED_SOURCES = new Set(["SMS", "STATEMENT"]);

export function accountFamily(type) {
    if (BANK_TYPES.has(type)) return "BANK";
    if (type === "CreditCard") return "CARD";
    return null;
}

// Input must come from an internal parser, never directly from an HTTP body.
export function normalizeAccountEvidence(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new Error("Invalid account evidence.");
    }

    const { source, accType, accountLast4 } = input;
    if (!SUPPORTED_SOURCES.has(source)) throw new Error("Unsupported discovery source.");
    if (!accountFamily(accType)) throw new Error("Unsupported discovery account type.");
    if (typeof accountLast4 !== "string" || !/^\d{4}$/.test(accountLast4)) {
        throw new Error("Account mask must contain exactly four digits.");
    }

    if (typeof input.institutionCode !== "string" ||
        !/^[A-Za-z0-9_-]{1,50}$/.test(input.institutionCode.trim())) {
        throw new Error("Invalid institution code.");
    }

    const institutionCode = input.institutionCode.trim().toUpperCase();
    const institutionName = input.institutionName ?? institutionCode;

    if (typeof institutionName !== "string" ||
        !institutionName.trim() || institutionName.trim().length > 70) {
        throw new Error("Invalid institution name.");
    }

    let sourceNamespace = null;
    let stableAccountId = null;

    // Only a supported statement parser may supply a strong identity today.
    // A masked SMS account number never qualifies.
    if (source === "STATEMENT" && input.stableAccountId != null) {
        if (typeof input.stableAccountId !== "string" ||
            input.stableAccountId.trim().length < 8 ||
            input.stableAccountId.trim().length > 256) {
            throw new Error("Invalid stable source account identifier.");
        }
        if (typeof input.sourceNamespace !== "string" ||
            !/^[a-zA-Z0-9_-]{1,100}$/.test(input.sourceNamespace)) {
            throw new Error("A stable source namespace is required.");
        }
        stableAccountId = input.stableAccountId.trim();
        sourceNamespace = input.sourceNamespace.toLowerCase();
    }

    return {
        source, accType, accountLast4, institutionCode,
        institutionName: institutionName.trim(),
        sourceNamespace, stableAccountId
    };
}

// A stable ID must be canonicalized and validated by the parser.
// This digest is user-scoped; the raw identifier is never persisted.
export function generateAccountIdentityKey(userId, evidence, secret = process.env.ACCOUNT_IDENTITY_SECRET) {
    if (!evidence.stableAccountId) return null;
    if (typeof secret !== "string" || !/^[0-9a-f]{64}$/i.test(secret)) {
        throw new Error("ACCOUNT_IDENTITY_SECRET must be a 32-byte hex key.");
    }

    return createHmac("sha256", Buffer.from(secret, "hex"))
        .update(JSON.stringify([
            "account-identity-v1",
            String(userId),
            evidence.source,
            evidence.sourceNamespace,
            evidence.institutionCode,
            accountFamily(evidence.accType),
            evidence.stableAccountId
        ]))
        .digest("hex");
}

// Missing wallet metadata does not establish that two accounts are different.
// Savings, salary, current and generic bank accounts are compatible candidates.
export function isAccountCandidate(wallet, evidence) {
    if (accountFamily(wallet.accType) !== accountFamily(evidence.accType)) return false;
    if (wallet.institutionCode && wallet.institutionCode.toUpperCase() !== evidence.institutionCode) return false;
    if (wallet.accountLast4 && wallet.accountLast4 !== evidence.accountLast4) return false;
    return true;
}
