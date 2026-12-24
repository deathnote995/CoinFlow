import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptanceBlocker, sortedTransferLegs, isReviewCandidate, candidateMatchesActivity, isResolutionReplay } from "../src/utils/transactionReview.util.js";
import { calculateBalanceFromAnchor } from "../src/services/balance.service.js";

const base = { _id: "pending", userId: "U", walletId: "A", amountPaise: 50000, direction: "DEBIT",
    currency: "INR", type: "expense", date: new Date("2025-01-02T12:00:00Z"), datePrecision: "DATETIME", reviewStatus: "NEEDS_REVIEW" };
const accepted = { ...base, _id: "canonical", reviewStatus: "ACCEPTED" };
const anchor = { asOf: new Date("2025-01-02T18:29:59.999Z") };

test("date-only row needs full day anchor, not an intraday cutoff", () => {
    const day = { ...base, datePrecision: "DATE", date: new Date("2025-01-01T18:30:00Z") };
    assert.ok(acceptanceBlocker(day, null));
    assert.ok(acceptanceBlocker(day, { asOf: new Date("2025-01-02T08:00:00Z") }));
    assert.equal(acceptanceBlocker(day, anchor), null);
});
test("exact timestamp equality is blocked; earlier/later exact instants are allowed", () => {
    assert.ok(acceptanceBlocker(base, { asOf: base.date }));
    assert.equal(acceptanceBlocker(base, anchor), null);
    assert.equal(acceptanceBlocker(base, { asOf: new Date("2025-01-01") }), null);
    assert.equal(acceptanceBlocker(base, null), null);
});
test("candidate requires accepted, same owner/account/amount/direction/currency", () => {
    assert.equal(isReviewCandidate(base, accepted), true);
    for (const changes of [{ userId: "other" }, { walletId: "B" }, { amountPaise: 1 }, { direction: "CREDIT" },
        { reviewStatus: "NEEDS_REVIEW" }, { reviewStatus: "DUPLICATE" }, { currency: "USD" }, { _id: "pending" }]) {
        assert.equal(isReviewCandidate(base, { ...accepted, ...changes }), false);
    }
});
test("IST date boundary and reference evidence", () => {
    const midnight = new Date("2025-01-02T18:30:00Z");
    assert.equal(isReviewCandidate(base, { ...accepted, date: midnight }), false);
    assert.equal(isReviewCandidate({ ...base, referenceId: "bank-ref" }, { ...accepted, date: midnight, referenceId: "bank-ref" }), true);
});
const debit = { ...base, type: "transfer", transferGroupId: "g1", relatedWalletId: "B" };
const credit = { ...debit, _id: "leg2", walletId: "B", relatedWalletId: "A", direction: "CREDIT" };
const candidateDebit = { ...debit, _id: "existing1", transferGroupId: "g2", reviewStatus: "ACCEPTED" };
const candidateCredit = { ...credit, _id: "existing2", transferGroupId: "g2", reviewStatus: "ACCEPTED" };
test("transfer candidate requires both reciprocal, matching legs", () => {
    assert.deepEqual(sortedTransferLegs([credit, debit]), [debit, credit]);
    assert.equal(sortedTransferLegs([debit]), null);
    assert.equal(sortedTransferLegs([debit, { ...credit, amountPaise: 1 }]), null);
    assert.equal(candidateMatchesActivity([debit, credit], [candidateCredit, candidateDebit]), true);
    assert.equal(candidateMatchesActivity([debit, credit], [candidateDebit]), false);
    assert.equal(candidateMatchesActivity([debit, credit], [candidateDebit, { ...candidateCredit, reviewStatus: "DUPLICATE" }]), false);
});
test("a retry must be the same resolved action and candidate", () => {
    const row = { ...base, reviewStatus: "DUPLICATE", reviewResolution: { decision: "MARK_DUPLICATE", duplicateOf: "canonical" } };
    assert.equal(isResolutionReplay([row], "MARK_DUPLICATE", "canonical"), true);
    assert.equal(isResolutionReplay([row], "MARK_DUPLICATE", "other"), false);
    assert.equal(isResolutionReplay([row], "ACCEPT"), false);
    assert.equal(isResolutionReplay([accepted], "ACCEPT"), false);
});
test("reconciliation applies only accepted post-anchor exact-time entries", () => {
    const wallet = { accType: "Savings", openingBalancePaise: 100000, openingBalanceAsOf: new Date("2025-01-01") };
    const result = calculateBalanceFromAnchor({ wallet, transactions: [base, accepted, { ...accepted, reviewStatus: "DUPLICATE" }] });
    assert.equal(result.curBalancePaise, 50000);
});
