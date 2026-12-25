import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (await readFile(new URL("../src/store/useDashboardStore.js", import.meta.url), "utf8")).replace(/\r\n/g,"\n");
let resolveReview, summary;
globalThis.__reviewStoreTest = {
  create: initialize => {
    let state;
    state = initialize(update => { state = { ...state, ...(typeof update === "function" ? update(state) : update) }; }, () => state);
    return { getState: () => state };
  },
  resolveTransactionReview: (...args) => resolveReview(...args),
  fetchWalletSummary: (...args) => summary(...args)
};
const mocked = source.replace(/^import[\s\S]*?;\n/gm, "");
const { useDashboardStore: store } = await import("data:text/javascript;base64," + Buffer.from(
  "const {create, resolveTransactionReview, fetchWalletSummary} = globalThis.__reviewStoreTest;\n" + mocked
).toString("base64"));
const state = () => store.getState();
function setup() {
  state().resetDashboard();
  state().setCurrentUser({ id: "owner" });
  summary = async () => ({ success: true, data: { allAssets: [{ _id: "A", curBalancePaise: 900 }] } });
}
test("review success reloads server summary and invalidates history", async () => {
  setup();
  resolveReview = async (id, payload) => {
    assert.equal(id, "tx"); assert.deepEqual(payload, { decision: "ACCEPT" });
    return { replay: false, transactions: [] };
  };
  const response = await state().submitLedgerReview("tx", { decision: "ACCEPT" });
  assert.equal(response.refreshed, true);
  assert.equal(state().ledgerRevision, 1);
  assert.equal(state().wallets[0].curBalancePaise, 900);
});
test("a review timeout can be retried; success survives summary failure", async () => {
  setup();
  resolveReview = async () => { throw new Error("timeout"); };
  await assert.rejects(state().submitLedgerReview("tx", { decision: "ACCEPT" }));
  assert.equal(state().transactionMutationLoading, false);
  resolveReview = async () => ({ replay: true, transactions: [] });
  summary = async () => { throw new Error("network"); };
  const response = await state().submitLedgerReview("tx", { decision: "ACCEPT" });
  assert.equal(response.result.replay, true);
  assert.equal(response.refreshed, false);
});
test("concurrent frontend submission blocked and logout invalidates late response", async () => {
  setup(); await state().fetchDashboardData();
  let finish;
  resolveReview = () => new Promise(resolve => { finish = resolve; });
  const request = state().submitLedgerReview("tx", { decision: "ACCEPT" });
  await assert.rejects(state().submitLedgerReview("tx", { decision: "ACCEPT" }));
  state().resetDashboard();
  finish({ replay: false, transactions: [] });
  assert.equal(await request, null);
  assert.equal(state().financialSummary, null);
  assert.equal(state().ledgerRevision, 0);
});
