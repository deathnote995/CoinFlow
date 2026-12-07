// import { createHash } from 'node:crypto';

// export const generateTransactionHash = ({ walletId, date, amount, type, description }) => {
//     const normalizedDate = new Date(date || Date.now()).toISOString().split('T')[0]; // YYYY-MM-DD
//     const normalizedDesc = description.trim().toLowerCase();
//     const rawFingerprint = `${walletId}|${normalizedDate}|${Number(amount)}|${type}|${normalizedDesc}`;

//     return createHash('sha256').update(rawFingerprint).digest('hex');
// };


import { createHash } from "node:crypto";

const sha256 = (value) => {
    return createHash("sha256")
        .update(JSON.stringify(value))
        .digest("hex");
};


/**
 * Generate a stable deduplication key.
 *
 * sourceRecordId must identify a stable record
 * within the supplied source namespace.
 */
export const generateDeduplicationKey = ({
    walletId,
    source,
    sourceNamespace,
    sourceRecordId
}) => {

    if (
        !walletId ||
        !source ||
        !sourceNamespace ||
        typeof sourceRecordId !== "string" ||
        !sourceRecordId.trim()
    ) {
        throw new Error(
            "Insufficient information for deduplication"
        );
    }

    return sha256([
        String(walletId),
        source,
        sourceNamespace,
        sourceRecordId.trim()
    ]);
};


/**
 * Generate a fingerprint for possible duplicate matching.
 *
 * A matching fingerprint is not proof that two
 * transactions are identical.
 */
export const generateTransactionFingerprint = ({
    walletId,
    date,
    amountPaise,
    direction,
    description = ""
}) => {

    const transactionDate = new Date(date);

    if (!Number.isFinite(transactionDate.getTime())) {
        throw new Error("Invalid transaction date");
    }

    const normalizedDescription = description
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");

    return sha256([
        String(walletId),
        transactionDate.toISOString(),
        amountPaise,
        direction,
        normalizedDescription
    ]);
};


/**
 * Temporary compatibility with the existing controller.
 * Remove after the transaction service is implemented.
 */
export const generateTransactionHash = ({
    walletId,
    date,
    amount,
    type,
    description
}) => {

    const normalizedDate = new Date(
        date || Date.now()
    ).toISOString().split("T")[0];

    const normalizedDesc = description
        .trim()
        .toLowerCase();

    const rawFingerprint =
        `${walletId}|${normalizedDate}|` +
        `${Number(amount)}|${type}|${normalizedDesc}`;

    return createHash("sha256")
        .update(rawFingerprint)
        .digest("hex");
};
