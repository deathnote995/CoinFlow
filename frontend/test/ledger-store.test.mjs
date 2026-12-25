import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Execute the actual store initializer with small in-memory test doubles.
// No database, React runtime, installed frontend dependencies or live server required.
const source = (await readFile(new URL("../src/store/useDashboardStore.js", import.meta.url), "utf8")).replace(/\r\n/g,"\n");
let write, transfer, summary;
globalThis.__coinflowTest = {
  create: initializer => {
    let state;
    const set = update => { state = { ...state, ...(typeof update === "function" ? update(state) : update) }; };
    const get = () => state;
    state = initializer(set, get);
    return { getState: get };
  },
  fetchWalletSummary: (...args) => summary(...args),
  createManualTransaction: (...args) => write(...args),
  createTransfer: (...args) => transfer(...args),
  createWallet: () => {}, archiveWallet: () => {}, updateWallet: () => {}
};
const mocked = source.replace(/^import[\s\S]*?;\n/gm, "") +
  "\n";
const { useDashboardStore: store } = await import("data:text/javascript;base64," + Buffer.from(
  "const { create, fetchWalletSummary, createWallet, archiveWallet, updateWallet, createManualTransaction, createTransfer } = globalThis.__coinflowTest;\n" + mocked
).toString("base64"));
const state = () => store.getState();
const entry = { kind: "manual", payload: { sourceRecordId: "test-request", amount: "1.00" } };
function setup() {
  state().resetDashboard();
  state().setCurrentUser({ id: "owner" });
  summary = async () => ({ success: true, data: { allAssets: [{ _id: "wallet", curBalancePaise: 900 }] } });
}

test("write success refreshes authoritative summary", async () => {
  setup(); write = async () => ({ duplicate: false });
  const result = await state().submitLedgerEntry(entry);
  assert.equal(result.refreshed, true);
  assert.equal(state().wallets[0].curBalancePaise, 900);
  assert.equal(state().pendingTransaction, null);
  assert.equal(state().ledgerRevision, 1);
});
test("timeout preserves request; retry reuses identical UUID and payload", async () => {
  setup(); write = async () => { throw new Error("timeout"); };
  await assert.rejects(state().submitLedgerEntry(entry));
  assert.deepEqual(state().pendingTransaction, entry);
  await assert.rejects(state().submitLedgerEntry({ ...entry }));
  write = async payload => { assert.deepEqual(payload, entry.payload); return { duplicate: true }; };
  const result = await state().submitLedgerEntry();
  assert.equal(result.result.duplicate, true);
  assert.equal(state().pendingTransaction, null);
});
test("known rejection clears pending; success with refresh failure stays successful", async () => {
  setup(); write = async () => { throw Object.assign(new Error("Bad request"), { status: 400 }); };
  await assert.rejects(state().submitLedgerEntry(entry));
  assert.equal(state().pendingTransaction, null);
  write = async () => ({ duplicate: false });
  summary = async () => { throw new Error("unavailable"); };
  const result = await state().submitLedgerEntry(entry);
  assert.equal(result.refreshed, false);
  assert.equal(state().pendingTransaction, null);
});
test("double click is blocked; logout ignores late mutation response and clears data", async () => {
  setup(); await state().fetchDashboardData();
  let resolve;
  write = () => new Promise(r => { resolve = r; });
  const first = state().submitLedgerEntry(entry);
  await assert.rejects(state().submitLedgerEntry(entry));
  state().resetDashboard();
  resolve({ duplicate: false });
  assert.equal(await first, null);
  assert.equal(state().financialSummary, null);
  assert.deepEqual(state().wallets, []);
  assert.equal(state().pendingTransaction, null);
});
test("transfer routes to transfer API", async () => {
  setup();
  transfer = async payload => { assert.equal(payload.sourceRecordId, "transfer"); return { duplicate: false }; };
  const result = await state().submitLedgerEntry({ kind: "transfer", payload: { sourceRecordId: "transfer" } });
  assert.equal(result.refreshed, true);
});
