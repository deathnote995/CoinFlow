const BANK_ACCOUNT_TYPES = Object.freeze([
    "BankAccount",
    "Savings",
    "Current",
    "Salary"
]);

const normalizeCode = (value) => {
    return typeof value === "string"
        ? value.trim().toUpperCase()
        : null;
};

const normalizeLast4 = (value) => {
    return typeof value === "string" &&
        /^\d{4}$/.test(value)
        ? value
        : null;
};

const formatCandidate = (wallet) => ({
    walletId: String(wallet._id),
    accName: wallet.accName,
    accType: wallet.accType,
    institutionCode: wallet.institutionCode,
    institutionName: wallet.institutionName,
    accountLast4: wallet.accountLast4,
    identityStatus: wallet.identityStatus,
    isActive: wallet.isActive,
    curBalancePaise: wallet.curBalancePaise,
    balanceStatus: wallet.balanceStatus
});

export const discoverStatementAccount = ({
    accountHint,
    wallets = []
}) => {

    const institutionCode = normalizeCode(
        accountHint?.institutionCode
    );

    const institutionName =
        typeof accountHint?.institutionName === "string"
            ? accountHint.institutionName.trim()
            : null;

    const accountLast4 = normalizeLast4(
        accountHint?.accountLast4
    );

    const eligibleWallets = wallets.filter(
        wallet =>
            BANK_ACCOUNT_TYPES.includes(wallet.accType)
    );

    const activeWallets = eligibleWallets.filter(
        wallet => wallet.isActive === true
    );

    const baseResult = {
        institutionCode,
        institutionName,
        accountLast4,
        recommendedWalletId: null,
        candidates: [],
        archivedCandidates: [],
        requiresConfirmation: true,
        proposedWallet: null
    };

    if (!institutionCode || !accountLast4) {

        return {
            ...baseResult,
            status: "INSUFFICIENT_IDENTITY",
            candidates: activeWallets
                .map(formatCandidate)
        };

    }

    const matches = eligibleWallets.filter(
        wallet =>
            normalizeCode(wallet.institutionCode)
                === institutionCode &&
            normalizeLast4(wallet.accountLast4)
                === accountLast4
    );

    const activeMatches = matches.filter(
        wallet => wallet.isActive === true
    );

    const archivedMatches = matches.filter(
        wallet => wallet.isActive === false
    );

    const proposedWallet = {
        accName:
            `${institutionCode} Account ••••${accountLast4}`,

        accType: "BankAccount",

        institutionCode,
        institutionName,
        accountLast4,

        currency: "INR",

        discoverySource: "STATEMENT",

        identityStatus: "UNVERIFIED",

        openingBalancePaise: null,

        curBalancePaise: null,

        balanceStatus: "UNKNOWN"
    };

    const result = {
        ...baseResult,

        candidates:
            activeMatches.map(formatCandidate),

        archivedCandidates:
            archivedMatches.map(formatCandidate),

        proposedWallet
    };

    if (activeMatches.length > 1) {

        return {
            ...result,
            status: "AMBIGUOUS_MATCH"
        };

    }

    if (archivedMatches.length > 0) {

        return {
            ...result,
            status: "ARCHIVED_MATCH"
        };

    }

    if (activeMatches.length === 1) {

        return {
            ...result,
            status: "EXISTING_ACCOUNT",

            recommendedWalletId:
                String(activeMatches[0]._id)
        };

    }

    return {
        ...result,
        status: "NEW_ACCOUNT"
    };

};