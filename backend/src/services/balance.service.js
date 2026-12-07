
import {
    LIQUID_ACCOUNT_TYPES,
    DEPOSIT_ACCOUNT_TYPES,
    INVESTMENT_ACCOUNT_TYPES,
    LIABILITY_ACCOUNT_TYPES
} from "../constants/finance.constants.js";

import {
    rupeesToPaise,
    addPaise,
    isPositivePaise,
    isValidPaise
} from "../utils/money.util.js";


export const isLiabilityAccount = (accType) => {
    return LIABILITY_ACCOUNT_TYPES.includes(accType);
};


export const isLiquidAccount = (accType) => {
    return LIQUID_ACCOUNT_TYPES.includes(accType);
};


/**
 * Calculate how a transaction affects an account.
 */
export const calculateBalanceDelta = ({
    accType,
    direction,
    amountPaise
}) => {

    if (!isPositivePaise(amountPaise)) {
        throw new Error("Invalid transaction amount");
    }

    if (!["DEBIT", "CREDIT"].includes(direction)) {
        throw new Error("Invalid transaction direction");
    }

    // Credit card purchases increase outstanding debt.
    // Repayments and refunds reduce outstanding debt.

    if (isLiabilityAccount(accType)) {

        return direction === "DEBIT"
            ? amountPaise
            : -amountPaise;
    }

    // Asset accounts

    return direction === "CREDIT"
        ? amountPaise
        : -amountPaise;
};


/**
 * Resolve wallet-specific or inherited alert threshold.
 */
export const getEffectiveThresholdPaise = (
    wallet,
    user
) => {

    if (
        wallet.balanceAlertThresholdPaise !== null &&
        wallet.balanceAlertThresholdPaise !== undefined
    ) {
        return wallet.balanceAlertThresholdPaise;
    }

    return rupeesToPaise(
        user.balanceAlertThreshold ?? 500
    );
};


/**
 * Determine current low-balance status.
 */
export const isLowBalance = (wallet, user) => {

    if (
        !wallet.isActive ||
        !wallet.balanceAlertsEnabled ||
        !isLiquidAccount(wallet.accType) ||
        !isValidPaise(wallet.curBalancePaise)
    ) {
        return false;
    }

    const threshold = getEffectiveThresholdPaise(
        wallet,
        user
    );

    return wallet.curBalancePaise < threshold;
};


/**
 * Detect a downward threshold crossing.
 *
 * This function does not send notifications.
 */
export const hasCrossedLowBalanceThreshold = ({
    wallet,
    user,
    previousBalancePaise,
    currentBalancePaise
}) => {

    if (
        !wallet.isActive ||
        !wallet.balanceAlertsEnabled ||
        !isLiquidAccount(wallet.accType) ||
        !isValidPaise(previousBalancePaise) ||
        !isValidPaise(currentBalancePaise)
    ) {
        return false;
    }

    const threshold = getEffectiveThresholdPaise(
        wallet,
        user
    );

    return (
        previousBalancePaise >= threshold &&
        currentBalancePaise < threshold
    );
};


/**
 * Calculate financial summary from active wallets.
 *
 * Unknown balances are excluded from monetary totals
 * and counted separately.
 */
export const calculateFinancialSummary = (wallets) => {

    const summary = {

        totalAssetsPaise: 0,
        totalLiabilitiesPaise: 0,
        totalNetWorthPaise: 0,

        liquidBalancePaise: 0,
        depositBalancePaise: 0,
        investmentBalancePaise: 0,

        activeWalletsCount: 0,
        runningFDsCount: 0,
        runningRDsCount: 0,
        investmentAccountsCount: 0,
        creditCardsCount: 0,

        unknownBalanceCount: 0,
        estimatedBalanceCount: 0
    };

    for (const wallet of wallets) {

        if (!wallet.isActive) continue;

        const type = wallet.accType;

        summary.activeWalletsCount++;

        if (type === "FD") {
            summary.runningFDsCount++;
        }

        if (type === "RD") {
            summary.runningRDsCount++;
        }

        if (INVESTMENT_ACCOUNT_TYPES.includes(type)) {
            summary.investmentAccountsCount++;
        }

        if (isLiabilityAccount(type)) {
            summary.creditCardsCount++;
        }

        if (!isValidPaise(wallet.curBalancePaise)) {
            summary.unknownBalanceCount++;
            continue;
        }

        if (wallet.balanceStatus === "ESTIMATED") {
            summary.estimatedBalanceCount++;
        }

        const balance = wallet.curBalancePaise;

        if (isLiabilityAccount(type)) {

            if (balance >= 0) {

                summary.totalLiabilitiesPaise = addPaise(
                    summary.totalLiabilitiesPaise,
                    balance
                );

            } else {

                // Credit card overpayment

                summary.totalAssetsPaise = addPaise(
                    summary.totalAssetsPaise,
                    -balance
                );
            }

            continue;
        }

        if (balance >= 0) {

            summary.totalAssetsPaise = addPaise(
                summary.totalAssetsPaise,
                balance
            );

        } else {

            // Negative asset balance represents debt

            summary.totalLiabilitiesPaise = addPaise(
                summary.totalLiabilitiesPaise,
                -balance
            );
        }

        if (isLiquidAccount(type)) {

            summary.liquidBalancePaise = addPaise(
                summary.liquidBalancePaise,
                balance
            );

        } else if (DEPOSIT_ACCOUNT_TYPES.includes(type)) {

            summary.depositBalancePaise = addPaise(
                summary.depositBalancePaise,
                balance
            );

        } else if (
            INVESTMENT_ACCOUNT_TYPES.includes(type)
        ) {

            summary.investmentBalancePaise = addPaise(
                summary.investmentBalancePaise,
                balance
            );
        }
    }

    summary.totalNetWorthPaise = addPaise(
        summary.totalAssetsPaise,
        -summary.totalLiabilitiesPaise
    );

    summary.isPartial =
        summary.unknownBalanceCount > 0;

    return summary;
};

