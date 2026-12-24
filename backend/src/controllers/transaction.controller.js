import Transaction from "../models/Transaction.model.js";

import logger from "../utils/logger.js";

import {
    TRANSACTION_TYPES,
    TRANSACTION_DIRECTIONS,
    DISCOVERY_SOURCES
} from "../constants/finance.constants.js";

import {
    rupeesToPaise
} from "../utils/money.util.js";

import {
    processTransaction,
    processTransfer,
    parseTransactionDate,
    TransactionError
} from "../services/transaction.service.js";

const isValidId = (value) => {

    return typeof value === "string" &&
        /^[a-fA-F0-9]{24}$/.test(value);

};

// const handleError = (res, error) => {

//     if (error instanceof TransactionError) {

//         return res.status(error.statusCode).json({

//             success: false,

//             message: error.message

//         });

//     }

//     logger.error(

//         `Transaction operation failed: ` +
//         `${error.name} (${error.code ?? "NO_CODE"})`

//     );

//     return res.status(500).json({

//         success: false,

//         message: "Unable to complete transaction operation."

//     });

// };

const handleError = (res, error) => {

    if (error instanceof TransactionError) {

        return res.status(error.statusCode).json({
            success: false,
            message: error.message
        });

    }

    logger.error(
        `Transaction operation failed: ` +
        `${error.name} (${error.code ?? "NO_CODE"})`
    );

    // Detailed debugging in development only
    if (process.env.NODE_ENV !== "production") {
        console.error(error.stack);
    }

    return res.status(500).json({
        success: false,
        message: "Unable to complete transaction operation."
    });

};

/*
 * Create a manual transaction.
 */

export const createTransaction = async (req, res) => {

    try {

        if (
            !req.body ||
            typeof req.body !== "object" ||
            Array.isArray(req.body)
        ) {

            throw new TransactionError(
                "Invalid request body."
            );

        }

        const {

            walletId,

            amount,

            direction,

            type,

            description,

            category,

            merchant,

            date,

            sourceRecordId

        } = req.body;

        let amountPaise;

        try {

            amountPaise = rupeesToPaise(amount);

        } catch {

            throw new TransactionError(
                "Invalid transaction amount."
            );

        }

        const result = await processTransaction({

            userId: req.user._id,

            input: {

                walletId,

                amountPaise,

                direction,

                type,

                description,

                category,

                merchant,

                date,

                sourceRecordId

            }

        });

        let message = "Transaction recorded successfully.";

        if (result.duplicate) {

            message = "Transaction already recorded.";

        } else if (result.needsReview) {

            message =
                "Transaction recorded and awaiting review.";

        }

        return res.status(
            result.duplicate ? 200 : 201
        ).json({

            success: true,

            message,

            data: result

        });

    } catch (error) {

        return handleError(res, error);

    }

};

/*
 * Retrieve authenticated user's transaction history.
 */

export const getFilteredWalletTransactions = async (
    req,
    res
) => {

    try {

        const {

            walletId,

            startDate,

            endDate,

            category,

            type,

            direction,

            source,

            reviewStatus,

            page = "1",

            limit = "20"

        } = req.query;

        const query = {

            userId: req.user._id

        };

        if (walletId !== undefined) {

            if (!isValidId(walletId)) {

                throw new TransactionError(
                    "Invalid wallet ID."
                );

            }

            query.walletId = walletId;

        }

        if (type !== undefined) {

            if (!TRANSACTION_TYPES.includes(type)) {

                throw new TransactionError(
                    "Invalid transaction type."
                );

            }

            query.type = type;

        }

        if (direction !== undefined) {

            if (
                !TRANSACTION_DIRECTIONS.includes(
                    direction
                )
            ) {

                throw new TransactionError(
                    "Invalid transaction direction."
                );

            }

            query.direction = direction;

        }

        if (source !== undefined) {

            if (!DISCOVERY_SOURCES.includes(source)) {

                throw new TransactionError(
                    "Invalid transaction source."
                );

            }

            query.source = source;

        }

        if (reviewStatus !== undefined) {

            if (
                !["ACCEPTED", "NEEDS_REVIEW", "DUPLICATE"].includes(
                    reviewStatus
                )
            ) {

                throw new TransactionError(
                    "Invalid review status."
                );

            }

            query.reviewStatus = reviewStatus;

        }

        if (category !== undefined) {

            if (
                typeof category !== "string" ||
                !category.trim() ||
                category.trim().length > 100
            ) {

                throw new TransactionError(
                    "Invalid transaction category."
                );

            }

            query.category = category.trim();

        }

        // startDate is inclusive.
        // endDate is exclusive.

        if (
            startDate !== undefined ||
            endDate !== undefined
        ) {

            query.date = {};

            if (startDate !== undefined) {

                query.date.$gte =
                    parseTransactionDate(startDate);

            }

            if (endDate !== undefined) {

                query.date.$lt =
                    parseTransactionDate(endDate);

            }

            if (
                query.date.$gte &&
                query.date.$lt &&
                query.date.$gte >= query.date.$lt
            ) {

                throw new TransactionError(
                    "Invalid transaction date range."
                );

            }

        }

        // Validate pagination.

        if (
            typeof page !== "string" ||
            typeof limit !== "string" ||
            !/^[1-9]\d*$/.test(page) ||
            !/^[1-9]\d*$/.test(limit)
        ) {

            throw new TransactionError(
                "Invalid pagination parameters."
            );

        }

        const currentPage = Number(page);

        const pageLimit = Number(limit);

        if (
            !Number.isSafeInteger(currentPage) ||
            currentPage > 10000 ||
            !Number.isSafeInteger(pageLimit) ||
            pageLimit > 100
        ) {

            throw new TransactionError(
                "Pagination exceeds supported limits."
            );

        }

        const skip = (currentPage - 1) * pageLimit;

        const [transactions, totalCount] =
            await Promise.all([

                Transaction.find(query)

                    .sort({
                        date: -1,
                        _id: -1
                    })

                    .skip(skip)

                    .limit(pageLimit)

                    .lean(),

                Transaction.countDocuments(query)

            ]);

        return res.status(200).json({

            success: true,

            currentPage,

            totalPages: Math.ceil(
                totalCount / pageLimit
            ),

            count: transactions.length,

            totalCount,

            data: transactions

        });

    } catch (error) {

        return handleError(res, error);

    }

};

/*
 * Bulk ingestion will be implemented after
 * account discovery and reconciliation.
 */

export const bulkCreateTransactions = async (
    req,
    res
) => {

    return res.status(501).json({

        success: false,

        message: "Bulk transaction ingestion is not available yet."

    });

};

export const createTransfer = async (req, res) => {

    try {

        const {
            fromWalletId,
            toWalletId,
            amount,
            description,
            date,
            sourceRecordId
        } = req.body || {};

        let amountPaise;

        try {

            amountPaise = rupeesToPaise(amount);

        } catch {

            throw new TransactionError(
                "Invalid transfer amount."
            );

        }

        const result = await processTransfer({

            userId: req.user._id,

            input: {
                fromWalletId,
                toWalletId,
                amountPaise,
                description,
                date,
                sourceRecordId
            }

        });

        let message = "Transfer recorded successfully.";

        if (result.duplicate) {

            message = "Transfer already recorded.";

        } else if (result.needsReview) {

            message = "Transfer recorded and awaiting review.";

        }

        return res.status(
            result.duplicate ? 200 : 201
        ).json({

            success: true,
            message,
            data: result

        });

    } catch (error) {

        return handleError(res, error);

    }

};
