import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAccountEvidence, generateAccountIdentityKey, isAccountCandidate } from "../src/utils/accountIdentity.util.js";

const secret = "a".repeat(64); // Synthetic test key only.
const userId = "111111111111111111111111";
const input = {
    source: "STATEMENT", institutionCode: "sbi",
    institutionName: "State Bank of India", accountLast4: "4821",
    accType: "Savings", sourceNamespace: "sbi-statement",
    stableAccountId: "synthetic-account-4821"
};
const evidence = normalizeAccountEvidence(input);

test("same source identity produces a stable key", () => {
    assert.equal(generateAccountIdentityKey(userId, evidence, secret),
        generateAccountIdentityKey(userId, evidence, secret));
});
test("two distinct account IDs with the same last four digits have distinct keys", () => {
    assert.notEqual(generateAccountIdentityKey(userId, evidence, secret),
        generateAccountIdentityKey(userId, {...evidence, stableAccountId:"another-account-4821"}, secret));
});
test("the same source identifier is isolated by user", () => {
    assert.notEqual(generateAccountIdentityKey(userId, evidence, secret),
        generateAccountIdentityKey("222222222222222222222222", evidence, secret));
});
test("SMS never produces a permanent identity even if a stable ID was supplied", () => {
    const sms = normalizeAccountEvidence({...input, source:"SMS"});
    assert.equal(generateAccountIdentityKey(userId, sms, secret), null);
});
test("reject malformed account mask and short stable identifier", () => {
    assert.throws(() => normalizeAccountEvidence({...input, accountLast4:"12"}));
    assert.throws(() => normalizeAccountEvidence({...input, stableAccountId:"4821"}));
});
test("generic and salary bank accounts are candidates", () => {
    const wallet = { institutionCode:"SBI", accountLast4:"4821" };
    assert.equal(isAccountCandidate({...wallet, accType:"BankAccount"}, evidence), true);
    assert.equal(isAccountCandidate({...wallet, accType:"Salary"}, evidence), true);
});
test("different institution, mask, or card type is not a bank candidate", () => {
    assert.equal(isAccountCandidate({accType:"Savings", institutionCode:"HDFC", accountLast4:"4821"}, evidence), false);
    assert.equal(isAccountCandidate({accType:"Savings", institutionCode:"SBI", accountLast4:"4321"}, evidence), false);
    assert.equal(isAccountCandidate({accType:"CreditCard", institutionCode:"SBI", accountLast4:"4821"}, evidence), false);
});
test("incomplete wallet metadata cannot exclude a potential match", () => {
    assert.equal(isAccountCandidate({accType:"Savings", institutionCode:null, accountLast4:null}, evidence), true);
});
test("missing or malformed secret fails closed for stable identity", () => {
    assert.throws(() => generateAccountIdentityKey(userId, evidence, "not-a-key"));
});
