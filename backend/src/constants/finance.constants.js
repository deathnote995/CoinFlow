
export const ACCOUNT_TYPES = Object.freeze([
    "BankAccount",
    "Savings",
    "Current",
    "Salary",
    "Cash",
    "Wallet",
    "CreditCard",
    "FD",
    "RD",
    "MutualFund",
    "Equity",
    "Investment"
]);


export const LIQUID_ACCOUNT_TYPES = Object.freeze([
    "BankAccount",
    "Savings",
    "Current",
    "Salary",
    "Cash",
    "Wallet"
]);


export const DEPOSIT_ACCOUNT_TYPES = Object.freeze([
    "FD",
    "RD"
]);


export const INVESTMENT_ACCOUNT_TYPES = Object.freeze([
    "MutualFund",
    "Equity",
    "Investment"
]);


export const LIABILITY_ACCOUNT_TYPES = Object.freeze([
    "CreditCard"
]);


export const DISCOVERY_SOURCES = Object.freeze([
    "MANUAL",
    "SMS",
    "STATEMENT",
    "CAS",
    "EMAIL",
    "AA"
]);


export const BALANCE_STATUSES = Object.freeze([
    "UNKNOWN",
    "MANUAL",
    "REPORTED",
    "ESTIMATED",
    "RECONCILED"
]);


export const TRANSACTION_TYPES = Object.freeze([
    "income",
    "expense",
    "transfer",
    "refund",
    "adjustment",
    "unclassified"
]);


export const TRANSACTION_DIRECTIONS = Object.freeze([
    "DEBIT",
    "CREDIT"
]);


export const ACCOUNT_IDENTITY_STATUSES = Object.freeze([
    "UNVERIFIED",
    "CONFIRMED",
    "AMBIGUOUS"
]);

