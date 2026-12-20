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
    calculateBalanceFromAnchor
} from "./balance.service.js";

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

                // Check potential duplicates.

                const possibleDuplicate =
                    await Transaction.exists({

                        userId,

                        walletId: wallet._id,

                        fingerprint: normalized.fingerprint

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

                                datePrecision: "DATETIME",

                                date: {
                                    $gt: balanceAnchor.asOf
                                }

                            })

                            .select(
                                "amountPaise direction date " +
                                "datePrecision reviewStatus"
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