import test from "node:test";
import assert from "node:assert/strict";
import {
    normalizeRows, normalizeSnapshot, dateOnlyStart, indianDayBounds,
    snapshotPlan, timestampReviewReason, batchDigest, normalizeBatchId
} from "../src/utils/statementIngestion.util.js";

const row = {
    sourceRecordId: "row-001", amountPaise: 5000,
    description: "Synthetic purchase", direction: "DEBIT",
    type: "expense", date: "2025-01-01", datePrecision: "DATE"
};
const normalized = normalizeRows([row]);
const cutoff = new Date("2025-01-01T18:29:59.999Z");
const anchor = { asOf: cutoff, amountPaise: 100000, status: "REPORTED" };

test("date-only statement rows preserve Indian calendar days", () => {
    assert.equal(dateOnlyStart("2025-01-01").toISOString(), "2024-12-31T18:30:00.000Z");
    assert.equal(indianDayBounds(new Date(normalized[0].date)).end.toISOString(), cutoff.toISOString());
});
test("invalid calendar dates and inconsistent directions are rejected", () => {
    assert.throws(() => normalizeRows([{ ...row, date: "2025-02-31" }]));
    assert.throws(() => normalizeRows([{ ...row, direction: "CREDIT" }]));
});
test("batch size is bounded", () => {
    assert.throws(() => normalizeRows([]));
    assert.throws(() => normalizeRows(Array(2001).fill(row)));
});
test("unsafe or nonpositive money is rejected", () => {
    for (const amountPaise of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "5000"]) {
        assert.throws(() => normalizeRows([{ ...row, amountPaise }]));
    }
});
test("historical date-only rows are accepted for history", () => {
    assert.equal(timestampReviewReason(normalized[0], anchor), null);
});
test("date-only rows after or overlapping the anchor require review", () => {
    assert.equal(timestampReviewReason(normalized[0], { ...anchor, asOf: new Date("2025-01-01T08:00:00.000Z") }), "AMBIGUOUS_TIMESTAMP");
    assert.equal(timestampReviewReason(normalized[0], null), "AMBIGUOUS_TIMESTAMP");
});
test("snapshot must include the full possible date-only day", () => {
    assert.throws(() => normalizeSnapshot({ amountPaise: 100, asOf: "2025-01-01T08:00:00.000Z" }, normalized));
    assert.equal(normalizeSnapshot({ amountPaise: 0, asOf: cutoff.toISOString() }, normalized).amountPaise, 0);
});
test("older snapshots cannot replace the latest anchor", () => {
    const plan = snapshotPlan({}, anchor, { amountPaise: 1, asOf: "2024-12-31T18:29:59.999Z" });
    assert.equal(plan.status, "OLDER_IGNORED");
    assert.deepEqual(plan.updates, {});
});
test("same reported timestamp with conflicting balance fails", () => {
    const wallet = { reportedBalancePaise: 100, reportedBalanceAsOf: cutoff };
    assert.throws(() => snapshotPlan(wallet, anchor, { amountPaise: 200, asOf: cutoff.toISOString() }));
    assert.equal(snapshotPlan(wallet, anchor, { amountPaise: 100, asOf: cutoff.toISOString() }).status, "UNCHANGED");
});
test("new reliable snapshot is applied", () => {
    const plan = snapshotPlan({}, anchor, { amountPaise: -200, asOf: "2025-01-02T18:29:59.999Z" });
    assert.equal(plan.status, "APPLIED");
    assert.equal(plan.updates.reportedBalancePaise, -200);
});
test("stable digest changes if payload changes", () => {
    const key = "a".repeat(64);
    assert.equal(batchDigest(normalized, key), batchDigest(normalized, key));
    assert.notEqual(batchDigest(normalized, key), batchDigest([{...normalized[0], amountPaise:6000}], key));
});
test("UUID validation rejects invalid identifiers", () => {
    assert.throws(() => normalizeBatchId("not-a-uuid"));
    assert.equal(normalizeBatchId("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});
