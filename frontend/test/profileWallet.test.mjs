import { test } from "node:test";
import assert from "node:assert/strict";
import { profileWalletDetails } from "../src/utils/profileWallet.js";

test("profile uses canonical account fields and renders integer paise as rupees", () => {
  const w = profileWalletDetails({
    _id: "account-1", accName:"PNB Savings", accType:"Savings", accountLast4:"3139",
    curBalancePaise:1339977, balanceStatus:"ESTIMATED"
  });
  assert.equal(w.id, "account-1");
  assert.equal(w.name, "PNB Savings");
  assert.equal(w.type, "Savings account");
  assert.equal(w.balance, "₹13,399.77");
  assert.equal(w.last4, "3139");
  assert.equal(w.status, "ESTIMATED");
});

test("zero is valid but unknown or invalid balances never render as NaN or zero", () => {
  assert.equal(profileWalletDetails({curBalancePaise:0}).balance, "₹0.00");
  for (const amount of [null, undefined, NaN, Infinity, "50000", 12.34]) {
    assert.equal(profileWalletDetails({curBalancePaise:amount}).balance, "Not available");
  }
});

test("available balance is clearly separate from an unknown reconciled balance", () => {
  const w = profileWalletDetails({curBalancePaise:null, availableBalancePaise:1339977});
  assert.equal(w.balance, "Not available");
  assert.equal(w.availableBalance, "₹13,399.77");
});

test("credit card outstanding and credit balances are labelled correctly", () => {
  const debt = profileWalletDetails({accType:"CreditCard", curBalancePaise:50000});
  assert.equal(debt.balanceLabel, "Outstanding balance");
  assert.equal(debt.balance, "₹500.00");
  const credit = profileWalletDetails({accType:"CreditCard", curBalancePaise:-10000});
  assert.equal(credit.balanceLabel, "Credit balance");
  assert.equal(credit.balance,"₹100.00");
});

test("unavailable family operations do not grant or mutate family membership", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = (await readFile(new URL("../src/store/useDashboardStore.js", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const fakeCreate = init => {
    let state;
    const set = update => { state = {...state, ...(typeof update === "function" ? update(state) : update)}; };
    state = init(set, () => state);
    return { getState: () => state };
  };
  globalThis.__profileStoreTestCreate = fakeCreate;
  try{
    const code = "const create = globalThis.__profileStoreTestCreate;\n" + source.replace(/^import[\s\S]*?;\n/gm, "");
    const { useDashboardStore: store } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
    store.getState().setCurrentUser({id:"test-user"});
    assert.equal(store.getState().upgradeToFamilyWithMembers([{name:"Test",email:"test@example.invalid"}]).ok,false);
    assert.equal(store.getState().addFamilyMember({name:"Test"}).ok,false);
    assert.equal(store.getState().removeFamilyMember("test").ok,false);
    assert.equal(store.getState().accountPlan,"individual");
    assert.deepEqual(store.getState().familyMembers,[]);
    assert.equal(store.getState().dashboardView,"personal");
  } finally { delete globalThis.__profileStoreTestCreate; }
});
