import test from "node:test";
import assert from "node:assert/strict";

import {
    discoverStatementAccount
} from "../src/utils/statementAccountDiscovery.util.js";

const accountHint = {
    institutionCode: "SBI",
    institutionName: "State Bank of India",
    accountLast4: "4821"
};

const wallet = {
    _id: "6b1fa2a13d24fdd7803adb6e",
    accName: "SBI Savings",
    accType: "Savings",
    institutionCode: "SBI",
    accountLast4: "4821",
    identityStatus: "UNVERIFIED",
    isActive: true,
    curBalancePaise: 2500000,
    balanceStatus: "MANUAL"
};

test("Existing account is recommended", () => {

    const result = discoverStatementAccount({
        accountHint,
        wallets: [wallet]
    });

    assert.equal(
        result.status,
        "EXISTING_ACCOUNT"
    );

    assert.equal(
        result.recommendedWalletId,
        wallet._id
    );

    assert.equal(
        result.requiresConfirmation,
        true
    );

});

test("Unknown account produces wallet proposal", () => {

    const result = discoverStatementAccount({
        accountHint,
        wallets: []
    });

    assert.equal(
        result.status,
        "NEW_ACCOUNT"
    );

    assert.equal(
        result.proposedWallet.discoverySource,
        "STATEMENT"
    );

    assert.equal(
        result.proposedWallet.curBalancePaise,
        null
    );

});

test("Multiple matches require confirmation", () => {

    const result = discoverStatementAccount({
        accountHint,

        wallets: [
            wallet,
            {
                ...wallet,
                _id: "6b1fa2a13d24fdd7803adb6f"
            }
        ]
    });

    assert.equal(
        result.status,
        "AMBIGUOUS_MATCH"
    );

    assert.equal(result.candidates.length, 2);

    assert.equal(
        result.recommendedWalletId,
        null
    );

});

test("Archived accounts are not silently recreated", () => {

    const result = discoverStatementAccount({
        accountHint,

        wallets: [
            {
                ...wallet,
                isActive: false
            }
        ]
    });

    assert.equal(
        result.status,
        "ARCHIVED_MATCH"
    );

    assert.equal(
        result.archivedCandidates.length,
        1
    );

});

test("Missing account digits require selection", () => {

    const result = discoverStatementAccount({
        accountHint: {
            institutionCode: "SBI"
        },

        wallets: [wallet]
    });

    assert.equal(
        result.status,
        "INSUFFICIENT_IDENTITY"
    );

    assert.equal(
        result.recommendedWalletId,
        null
    );

});

test("Same digits at another bank do not match", () => {

    const result = discoverStatementAccount({
        accountHint,

        wallets: [
            {
                ...wallet,
                institutionCode: "HDFC"
            }
        ]
    });

    assert.equal(
        result.status,
        "NEW_ACCOUNT"
    );

});

test("Credit cards are excluded from bank account matching", () => {

    const result = discoverStatementAccount({
        accountHint,

        wallets: [
            {
                ...wallet,
                accType: "CreditCard"
            }
        ]
    });

    assert.equal(
        result.status,
        "NEW_ACCOUNT"
    );

});

test("Active and archived matches remain ambiguous", () => {

    const result = discoverStatementAccount({
        accountHint,

        wallets: [
            wallet,
            {
                ...wallet,
                _id: "6b1fa2a13d24fdd7803adb6f",
                isActive: false
            }
        ]
    });

    assert.equal(
        result.status,
        "ARCHIVED_MATCH"
    );

    assert.equal(
        result.recommendedWalletId,
        null
    );

});