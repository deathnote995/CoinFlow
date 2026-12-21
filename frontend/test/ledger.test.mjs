import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidAmount, formatPaise, makeDateFilters, groupLedgerEntries, displayLedgerDate } from "../src/utils/ledger.js";

test("strict positive rupee strings", () => {
  for (const value of ["1", "1.25", "0.01", "1000.00"]) assert.equal(isValidAmount(value), true);
  for (const value of ["0", "0.00", "-1", "1.234", "1e3", "1,000", "", 1, "9".repeat(100)]) assert.equal(isValidAmount(value), false);
});
test("paise conversion and unknown balances", () => {
  assert.equal(formatPaise(123456), "₹1,234.56");
  assert.equal(formatPaise(null), "Unknown");
  assert.equal(formatPaise(0), "₹0.00");
});
test("IST inclusive calendar days converted to exclusive UTC end", () => {
  assert.deepEqual(makeDateFilters("2026-12-21", "2026-12-21"), {
    startDate: "2026-12-20T18:30:00.000Z",
    endDate: "2026-12-21T18:30:00.000Z"
  });
  assert.equal(makeDateFilters("", "2026-12-31").endDate, "2026-12-31T18:30:00.000Z");
  assert.throws(() => makeDateFilters("2026-12-22", "2026-12-21"));
});
const debit = { _id: "1", type: "transfer", direction: "DEBIT", walletId: "A", relatedWalletId: "B", amountPaise: 50000, transferGroupId: "g" };
const credit = { ...debit, _id: "2", direction: "CREDIT", walletId: "B", relatedWalletId: "A" };
test("pair matching transfers without double display", () => {
  assert.deepEqual(groupLedgerEntries([credit, debit]), [{ key: "g", tx: debit, paired: credit }]);
});
test("partial or inconsistent pairs remain separate", () => {
  assert.equal(groupLedgerEntries([credit])[0].paired, null);
  assert.equal(groupLedgerEntries([credit, { ...debit, amountPaise: 100 }]).length, 2);
});
test("date-only rows do not invent a time", () => {
  const formatted = displayLedgerDate({ date: "2026-12-20T18:30:00.000Z", datePrecision: "DATE" });
  assert.match(formatted, /21 Dec 2026/);
  assert.doesNotMatch(formatted, /:/);
});
