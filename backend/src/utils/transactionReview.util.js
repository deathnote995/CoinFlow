import { indianDayBounds } from "./statementIngestion.util.js";

// No guessed dates, no change to original source data.
export function acceptanceBlocker(tx, anchor) {
    const date = new Date(tx.date);
    if (!Number.isFinite(date.getTime())) return "Invalid recorded transaction date.";
    if (tx.datePrecision === "DATE") {
        if (!anchor || indianDayBounds(date).end > anchor.asOf) {
            return "A date-only entry needs a reliable balance snapshot covering its entire day before it can be accepted.";
        }
    } else if (tx.datePrecision !== "DATETIME") {
        return "Unsupported recorded date precision.";
    } else if (anchor && date.getTime() === anchor.asOf.getTime()) {
        return "Transaction time equals the balance snapshot cutoff. A newer reliable snapshot is needed before acceptance.";
    }
    return null;
}

const id = value => String(value);
export function sortedTransferLegs(rows) {
    if (rows.length !== 2) return null;
    const debit = rows.find(r => r.direction === "DEBIT");
    const credit = rows.find(r => r.direction === "CREDIT");
    if (!debit || !credit || !debit.transferGroupId ||
        debit.transferGroupId !== credit.transferGroupId ||
        debit.type !== "transfer" || credit.type !== "transfer" ||
        id(debit.walletId) === id(credit.walletId) ||
        id(debit.relatedWalletId) !== id(credit.walletId) ||
        id(credit.relatedWalletId) !== id(debit.walletId) ||
        debit.amountPaise !== credit.amountPaise ||
        debit.currency !== credit.currency ||
        debit.datePrecision !== "DATETIME" || credit.datePrecision !== "DATETIME" ||
        new Date(debit.date).getTime() !== new Date(credit.date).getTime()) return null;
    return [debit, credit];
}

// Multiple signals are allowed, but are NOT proof of duplication.
// A selected candidate must agree on the core financial fields.
export function isReviewCandidate(tx, candidate) {
    if (!candidate || candidate.reviewStatus !== "ACCEPTED" ||
        id(tx._id) === id(candidate._id) ||
        id(tx.userId) !== id(candidate.userId) ||
        id(tx.walletId) !== id(candidate.walletId) ||
        tx.amountPaise !== candidate.amountPaise ||
        tx.direction !== candidate.direction ||
        tx.currency !== candidate.currency) return false;
    const candidateDate = new Date(candidate.date);
    const { start, end } = indianDayBounds(new Date(tx.date));
    return (candidateDate >= start && candidateDate <= end) ||
        Boolean(tx.fingerprint && tx.fingerprint === candidate.fingerprint) ||
        Boolean(tx.referenceId && tx.referenceId === candidate.referenceId);
}

export function candidateMatchesActivity(activity, candidates) {
    if (activity.length === 1) {
        return candidates.length === 1 && isReviewCandidate(activity[0], candidates[0]);
    }
    const canonical = sortedTransferLegs(candidates);
    return Boolean(canonical && activity.length === 2 &&
        isReviewCandidate(activity[0], canonical[0]) &&
        isReviewCandidate(activity[1], canonical[1]));
}

export function isResolutionReplay(activity, decision, candidateId) {
    const status = decision === "ACCEPT" ? "ACCEPTED" : "DUPLICATE";
    return activity.every(tx => tx.reviewStatus === status && tx.reviewResolution?.decision === decision) &&
        (decision === "ACCEPT" || id(activity[0].reviewResolution.duplicateOf) === id(candidateId));
}
