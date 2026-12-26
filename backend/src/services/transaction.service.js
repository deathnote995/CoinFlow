import mongoose from "mongoose";

import Wallet from "../models/Wallet.model.js";
import Transaction from "../models/Transaction.model.js";

import {
    TRANSACTION_DIRECTIONS
} from "../constants/finance.constants.js";

import {
    isPositivePaise
} from "../utils/money.util.js";

import {
    generateDeduplicationKey,
    generateTransactionFingerprint
} from "../utils/hash.util.js";

import {
    autoCategorizeTransaction
} from "./categorisation.service.js";

import {
    getBalanceAnchor,
    calculateBalanceFromAnchor,
    isLiquidAccount,
    isLiabilityAccount
} from "./balance.service.js";

import { indianDayBounds } from "../utils/statementIngestion.util.js";

export class TransactionError extends Error {

    constructor(message, statusCode = 400) {

        super(message);

        this.name = "TransactionError";

        this.statusCode = statusCode;

    }

}

const MANUAL_TRANSACTION_TYPES = [

    "income",

    "expense",

    "refund",

    "unclassified"

];

const isValidId = (value) => {

    return typeof value === "string" &&
        /^[a-fA-F0-9]{24}$/.test(value);

};

const normalizeText = (
    value,
    fieldName,
    maxLength,
    required = false
) => {

    if (value === undefined || value === null) {

        if (required) {

            throw new TransactionError(
                `${fieldName} is required.`
            );

        }

        return null;

    }

    if (typeof value !== "string") {

        throw new TransactionError(
            `Invalid ${fieldName}.`
        );

    }

    const normalized = value.trim();

    if (
        normalized.length > maxLength ||
        (required && normalized.length === 0)
    ) {

        throw new TransactionError(
            `Invalid ${fieldName}.`
        );

    }

    return normalized || null;

};

export const parseTransactionDate = (value) => {

    // Require an explicit timezone to avoid ambiguity.

    const datePattern =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

    if (
        typeof value !== "string" ||
        !datePattern.test(value)
    ) {

        throw new TransactionError(
            "Date must be an ISO timestamp with timezone."
        );

    }

    // Validate the calendar date separately because
    // JavaScript may normalize invalid dates.

    const calendarDate = value.slice(0, 10);

    const calendarCheck = new Date(
        `${calendarDate}T00:00:00.000Z`
    );

    if (
        !Number.isFinite(calendarCheck.getTime()) ||
        calendarCheck.toISOString().slice(0, 10)
            !== calendarDate
    ) {

        throw new TransactionError(
            "Invalid calendar date."
        );

    }

    if (Number(value.slice(11, 13)) > 23) {

        throw new TransactionError(
            "Invalid transaction hour."
        );

    }

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {

        throw new TransactionError(
            "Invalid transaction date."
        );

    }

    return date;

};

const normalizeTransaction = (input) => {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {

        throw new TransactionError(
            "Invalid transaction payload."
        );

    }

    if (!isValidId(input.walletId)) {

        throw new TransactionError(
            "Invalid wallet ID."
        );

    }

    if (!isPositivePaise(input.amountPaise)) {

        throw new TransactionError(
            "Amount must be positive integer paise."
        );

    }

    if (
        !TRANSACTION_DIRECTIONS.includes(
            input.direction
        )
    ) {

        throw new TransactionError(
            "Invalid transaction direction."
        );

    }

    const type = input.type ?? "unclassified";

    if (!MANUAL_TRANSACTION_TYPES.includes(type)) {

        throw new TransactionError(
            "Unsupported transaction type."
        );

    }

    if (
        type === "income" &&
        input.direction !== "CREDIT"
    ) {

        throw new TransactionError(
            "Income must have CREDIT direction."
        );

    }

    if (
        type === "expense" &&
        input.direction !== "DEBIT"
    ) {

        throw new TransactionError(
            "Expense must have DEBIT direction."
        );

    }

    if (
        type === "refund" &&
        input.direction !== "CREDIT"
    ) {

        throw new TransactionError(
            "Refund must have CREDIT direction."
        );

    }

    const description = normalizeText(
        input.description,
        "description",
        500,
        true
    );

    const merchant = normalizeText(
        input.merchant,
        "merchant",
        150
    );

    const category = normalizeText(
        input.category,
        "category",
        100
    ) || autoCategorizeTransaction(
        description,
        merchant || ""
    );

    const sourceRecordId = normalizeText(
        input.sourceRecordId,
        "source record ID",
        256,
        true
    );

    const date = parseTransactionDate(input.date);

    if (date.getTime() > Date.now()) {

        throw new TransactionError(
            "Future transactions are not supported."
        );

    }

    const walletId = input.walletId.toLowerCase();

    // The source is controlled by the server,
    // not by the incoming HTTP request.

    const source = "MANUAL";

    const sourceNamespace = "coinflow-web";

    const deduplicationKey = generateDeduplicationKey({

        walletId,

        source,

        sourceNamespace,

        sourceRecordId

    });

    const fingerprint = generateTransactionFingerprint({

        walletId,

        date,

        amountPaise: input.amountPaise,

        direction: input.direction,

        description

    });

    return {

        walletId,

        amountPaise: input.amountPaise,

        currency: "INR",

        direction: input.direction,

        type,

        category,

        description,

        merchant,

        date,

        datePrecision: "DATETIME",

        source,

        sourceNamespace,

        sourceRecordId,

        deduplicationKey,

        fingerprint

    };

};

/*
 * Verify that a repeated source record contains
 * the same financial information.
 */

const isSameTransaction = (existing, incoming) => {

    return (

        String(existing.walletId) === incoming.walletId &&

        existing.amountPaise === incoming.amountPaise &&

        existing.direction === incoming.direction &&

        existing.type === incoming.type &&

        existing.category === incoming.category &&

        existing.description === incoming.description &&

        (existing.merchant ?? null) === incoming.merchant &&

        new Date(existing.date).getTime() ===
            incoming.date.getTime()

    );

};

const buildResult = ({
    transaction,
    wallet,
    duplicate = false
}) => {

    return {

        duplicate,

        needsReview:
            transaction.reviewStatus === "NEEDS_REVIEW",

        transaction,

        wallet: {

            _id: wallet._id,

            accName: wallet.accName,

            accType: wallet.accType,

            curBalancePaise: wallet.curBalancePaise,

            balanceStatus: wallet.balanceStatus,

            balanceAsOf: wallet.balanceAsOf

        }

    };

};

/*
 * Core transaction processing.
 *
 * MongoDB guarantees that the transaction record
 * and wallet balance changes commit together.
 */

export const processTransaction = async ({
    userId,
    input
}) => {

    const normalized = normalizeTransaction(input);

    const session = await mongoose.startSession();

    try {

        return await session.withTransaction(

            async () => {

                /*
                 * Serialize transaction processing for
                 * this particular wallet.
                 *
                 * Updating the version field creates a
                 * write conflict if another operation is
                 * concurrently modifying the same wallet.
                 */

                const wallet = await Wallet.findOneAndUpdate(

                    {

                        _id: normalized.walletId,

                        userId,

                        isActive: true

                    },

                    {

                        $inc: { __v: 1 }

                    },

                    {

                        new: true,

                        session

                    }

                );

                if (!wallet) {

                    throw new TransactionError(
                        "Active wallet not found.",
                        404
                    );

                }

                // Check confirmed duplicate records.

                const existing = await Transaction.findOne({

                    userId,

                    deduplicationKey:
                        normalized.deduplicationKey

                }).session(session);

                if (existing) {

                    if (
                        !isSameTransaction(
                            existing,
                            normalized
                        )
                    ) {

                        throw new TransactionError(

                            "Source record ID was already used " +
                            "with different transaction data.",

                            409

                        );

                    }

                    return buildResult({

                        transaction: existing,

                        wallet,

                        duplicate: true

                    });

                }

                // Check potential duplicates, including earlier imported date-only rows.
                const { start, end } = indianDayBounds(normalized.date);

                const possibleDuplicate =
                    await Transaction.exists({

                        userId,

                        walletId: wallet._id,

                        amountPaise: normalized.amountPaise,
                        direction: normalized.direction,
                        reviewStatus: { $ne: "DUPLICATE" },
                        $or: [
                            { fingerprint: normalized.fingerprint },
                            { datePrecision: "DATE", date: { $gte: start, $lte: end } }
                        ]

                    }).session(session);

                const anchor = getBalanceAnchor(wallet);

                let reviewReason = null;

                if (possibleDuplicate) {

                    reviewReason = "POTENTIAL_DUPLICATE";

                } else if (
                    anchor &&
                    normalized.date.getTime() ===
                        anchor.asOf.getTime()
                ) {

                    reviewReason = "AMBIGUOUS_TIMESTAMP";

                }

                // Save the transaction within the session.

                const transaction = new Transaction({

                    ...normalized,

                    userId,

                    reviewStatus: reviewReason
                        ? "NEEDS_REVIEW"
                        : "ACCEPTED",

                    reviewReason

                });

                await transaction.save({ session });

                /*
                 * Transactions awaiting review are retained,
                 * but do not modify the financial balance.
                 */

                if (transaction.reviewStatus === "ACCEPTED") {

                    const balanceAnchor =
                        getBalanceAnchor(wallet);

                    let acceptedTransactions = [];

                    if (balanceAnchor) {

                        acceptedTransactions =
                            await Transaction.find({

                                userId,

                                walletId: wallet._id,

                                reviewStatus: "ACCEPTED",

                                $or: [{datePrecision:"DATETIME"},{datePrecision:"DATE",source:"SMS"}],

                                date: {
                                    $gt: balanceAnchor.asOf
                                }

                            })

                            .select(
                                "amountPaise direction date " +
                                "datePrecision reviewStatus source"
                            )

                            .sort({
                                date: 1,
                                _id: 1
                            })

                            .session(session)

                            .lean();

                    }

                    const calculatedBalance =
                        calculateBalanceFromAnchor({

                            wallet,

                            transactions: acceptedTransactions

                        });

                    wallet.curBalancePaise =
                        calculatedBalance.curBalancePaise;

                    wallet.balanceStatus =
                        calculatedBalance.balanceStatus;

                    wallet.balanceAsOf =
                        calculatedBalance.balanceAsOf;

                    await wallet.save({ session });

                }

                return buildResult({

                    transaction,

                    wallet

                });

            },

            {

                readConcern: {
                    level: "snapshot"
                },

                writeConcern: {
                    w: "majority"
                },

                readPreference: "primary"

            }

        );

    } catch (error) {

        /*
         * Additional protection for a concurrent
         * unique-index violation.
         */

        if (error.code === 11000) {

            const existing = await Transaction.findOne({

                userId,

                deduplicationKey:
                    normalized.deduplicationKey

            });

            if (existing) {

                if (
                    !isSameTransaction(
                        existing,
                        normalized
                    )
                ) {

                    throw new TransactionError(

                        "Source record ID conflicts with " +
                        "an existing transaction.",

                        409

                    );

                }

                const wallet = await Wallet.findOne({

                    _id: normalized.walletId,

                    userId,

                    isActive: true

                });

                if (!wallet) {

                    throw new TransactionError(
                        "Active wallet not found.",
                        404
                    );

                }

                return buildResult({

                    transaction: existing,

                    wallet,

                    duplicate: true

                });

            }

        }

        throw error;

    } finally {

        await session.endSession();

    }

};

const reconcileTransferWallet = async ({
    wallet,
    userId,
    session
}) => {

    const anchor = getBalanceAnchor(wallet);

    let acceptedTransactions = [];

    if (anchor) {

        acceptedTransactions = await Transaction.find({
            userId,
            walletId: wallet._id,

            reviewStatus: "ACCEPTED",
            $or: [{datePrecision:"DATETIME"},{datePrecision:"DATE",source:"SMS"}],

            date: {
                $gt: anchor.asOf
            }

        })
            .select(
                "amountPaise direction date " +
                "datePrecision reviewStatus source"
            )
            .sort({
                date: 1,
                _id: 1
            })
            .session(session)
            .lean();

    }

    const calculatedBalance = calculateBalanceFromAnchor({
        wallet,
        transactions: acceptedTransactions
    });

    wallet.curBalancePaise =
        calculatedBalance.curBalancePaise;

    wallet.balanceStatus =
        calculatedBalance.balanceStatus;

    wallet.balanceAsOf =
        calculatedBalance.balanceAsOf;

    await wallet.save({ session });

    return wallet;

};

export const processTransfer = async ({
    userId,
    input
}) => {

    const {
        fromWalletId,
        toWalletId,
        amountPaise,
        sourceRecordId,
        date
    } = input;

    // 1. Validate wallet IDs.

    if (
        !isValidId(fromWalletId) ||
        !isValidId(toWalletId)
    ) {
        throw new TransactionError(
            "Invalid wallet ID."
        );
    }

    const fromId = fromWalletId.toLowerCase();
    const toId = toWalletId.toLowerCase();

    if (fromId === toId) {
        throw new TransactionError(
            "Source and destination wallets must be different."
        );
    }

    // 2. Validate transfer amount.

    if (!isPositivePaise(amountPaise)) {
        throw new TransactionError(
            "Transfer amount must be positive."
        );
    }

    // 3. Validate unique client request ID.

    if (
        typeof sourceRecordId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            .test(sourceRecordId)
    ) {
        throw new TransactionError(
            "A valid source record UUID is required."
        );
    }

    // Stable across retries.

    const transferGroupId =
        sourceRecordId.toLowerCase();

    const transactionDate =
        parseTransactionDate(date);

    if (transactionDate.getTime() > Date.now()) {
        throw new TransactionError(
            "Future transfers are not supported."
        );
    }

    const description = normalizeText(
        input.description,
        "description",
        500
    ) || "Internal transfer";


    // 4. Prepare both transaction documents.

    const buildLeg = (
        walletId,
        relatedWalletId,
        direction
    ) => {

        const transaction = {
            userId,

            walletId,
            relatedWalletId,

            amountPaise,
            currency: "INR",

            direction,
            type: "transfer",
            category: "Transfer",

            description,
            merchant: null,

            date: transactionDate,
            datePrecision: "DATETIME",

            source: "MANUAL",
            sourceNamespace: "coinflow-transfer",
            sourceRecordId: transferGroupId,
            transferGroupId
        };

        return {
            ...transaction,

            deduplicationKey:
                generateDeduplicationKey(transaction),

            fingerprint:
                generateTransactionFingerprint(transaction)
        };

    };


    const legs = [

        buildLeg(fromId, toId, "DEBIT"),

        buildLeg(toId, fromId, "CREDIT")

    ];


    // Format response without returning entire wallet documents.

    const formatWallet = (wallet) => ({
        _id: wallet._id,
        accName: wallet.accName,
        accType: wallet.accType,
        curBalancePaise: wallet.curBalancePaise,
        balanceStatus: wallet.balanceStatus,
        balanceAsOf: wallet.balanceAsOf
    });

    const buildTransferResult = ({
        transactions,
        fromWallet,
        toWallet,
        duplicate = false
    }) => ({
        transferGroupId,

        duplicate,

        needsReview: transactions.some(
            tx => tx.reviewStatus === "NEEDS_REVIEW"
        ),

        transactions,

        wallets: {
            from: formatWallet(fromWallet),
            to: formatWallet(toWallet)
        }
    });


    // 5. Handle repeated transfer requests.

    const findExistingTransfer = async (session = null) => {

        const existing = await Transaction.find({
            userId,
            transferGroupId
        }).session(session);

        if (existing.length === 0) {
            return null;
        }

        const sameTransfer =
            existing.length === 2 &&

            legs.every(leg => {

                const match = existing.find(
                    tx => tx.direction === leg.direction
                );

                return match &&

                    isSameTransaction(match, leg) &&

                    String(match.relatedWalletId) ===
                        leg.relatedWalletId &&

                    match.sourceNamespace ===
                        leg.sourceNamespace &&

                    match.sourceRecordId ===
                        leg.sourceRecordId;

            });

        if (!sameTransfer) {
            throw new TransactionError(
                "Transfer ID already exists with different data.",
                409
            );
        }

        const fromWallet = await Wallet.findOne({
            _id: fromId,
            userId
        }).session(session);

        const toWallet = await Wallet.findOne({
            _id: toId,
            userId
        }).session(session);

        if (!fromWallet || !toWallet) {
            throw new TransactionError(
                "Associated wallet not found.",
                404
            );
        }

        return buildTransferResult({
            transactions: existing,
            fromWallet,
            toWallet,
            duplicate: true
        });

    };


    // 6. Start atomic MongoDB transaction.

    const session = await mongoose.startSession();

    let result;

    try {

        await session.withTransaction(async () => {

            const existing =
                await findExistingTransfer(session);

            if (existing) {

                result = existing;
                return;

            }


            // 7. Lock both wallets in a consistent order.

            const walletIds = [fromId, toId].sort();

            const wallets = new Map();

            for (const walletId of walletIds) {

                const wallet =
                    await Wallet.findOneAndUpdate({

                        _id: walletId,
                        userId,
                        isActive: true

                    }, {

                        $inc: {
                            __v: 1
                        }

                    }, {

                        new: true,
                        session

                    });

                if (!wallet) {

                    throw new TransactionError(
                        "Active wallet not found.",
                        404
                    );

                }

                wallets.set(walletId, wallet);

            }

            const fromWallet = wallets.get(fromId);
            const toWallet = wallets.get(toId);


            // 8. Validate permitted account types.

            if (!isLiquidAccount(fromWallet.accType)) {

                throw new TransactionError(
                    "Transfers must originate from a liquid account."
                );

            }

            if (
                !isLiquidAccount(toWallet.accType) &&
                !isLiabilityAccount(toWallet.accType)
            ) {

                throw new TransactionError(
                    "Unsupported destination account type."
                );

            }


            // 9. Check for potential duplicates.

            let reviewReason = null;

            for (const leg of legs) {

                const { start, end } = indianDayBounds(leg.date);
                const possibleDuplicate =
                    await Transaction.exists({

                        userId,
                        walletId: leg.walletId,
                        amountPaise: leg.amountPaise,
                        direction: leg.direction,
                        reviewStatus: { $ne: "DUPLICATE" },
                        $or: [
                            { fingerprint: leg.fingerprint },
                            { datePrecision: "DATE", date: { $gte: start, $lte: end } }
                        ]

                    }).session(session);

                if (possibleDuplicate) {

                    reviewReason = "POTENTIAL_DUPLICATE";
                    break;

                }

            }


            // Check for ambiguous balance timestamps.

            if (!reviewReason) {

                for (const wallet of wallets.values()) {

                    const anchor = getBalanceAnchor(wallet);

                    if (
                        anchor &&
                        transactionDate.getTime() ===
                            anchor.asOf.getTime()
                    ) {

                        reviewReason = "AMBIGUOUS_TIMESTAMP";
                        break;

                    }

                }

            }


            // 10. Save both transaction documents.

            const transactions = [];

            for (const leg of legs) {

                const transaction = new Transaction({

                    ...leg,

                    reviewStatus: reviewReason
                        ? "NEEDS_REVIEW"
                        : "ACCEPTED",

                    reviewReason

                });

                await transaction.save({ session });

                transactions.push(transaction);

            }


            // 11. Recalculate both wallet balances.

            if (!reviewReason) {

                await reconcileTransferWallet({
                    wallet: fromWallet,
                    userId,
                    session
                });

                await reconcileTransferWallet({
                    wallet: toWallet,
                    userId,
                    session
                });

            }


            // 12. Prepare response.

            result = buildTransferResult({
                transactions,
                fromWallet,
                toWallet
            });

        }, {

            readConcern: {
                level: "snapshot"
            },

            writeConcern: {
                w: "majority"
            },

            readPreference: "primary"

        });

        return result;

    } catch (error) {

        // Handle concurrent unique-index conflicts.

        if (error.code === 11000) {

            const existing =
                await findExistingTransfer();

            if (existing) {
                return existing;
            }

        }

        throw error;

    } finally {

        await session.endSession();

    }

};
