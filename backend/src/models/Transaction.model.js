
import mongoose from "mongoose";

import {
    TRANSACTION_TYPES,
    TRANSACTION_DIRECTIONS,
    DISCOVERY_SOURCES
} from "../constants/finance.constants.js";

import {
    isValidPaise,
    isPositivePaise
} from "../utils/money.util.js";


const transactionSchema = new mongoose.Schema({

    // Ownership

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },

    walletId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Wallet",
        required: true,
        immutable: true
    },


    // Monetary information

    amountPaise: {
        type: Number,
        required: true,
        validate: {
            validator: isPositivePaise,
            message: "Transaction amount must be positive integer paise"
        }
    },

    currency: {
        type: String,
        enum: ["INR"],
        default: "INR"
    },

    direction: {
        type: String,
        enum: TRANSACTION_DIRECTIONS,
        required: true
    },

    type: {
        type: String,
        enum: TRANSACTION_TYPES,
        default: "unclassified",
        required: true
    },


    // Transaction information

    category: {
        type: String,
        trim: true,
        maxlength: 100,
        default: "General"
    },

    classificationOrigin: { type: String, enum: ["AUTO", "RULE", "USER", "AI"], default: undefined },

    paymentChannel: { type: String, enum: ["UPI","CARD","BANK_TRANSFER","ATM_CASH","AUTO_DEBIT","CHEQUE","BANK_ADJUSTMENT","OTHER"], default: undefined },
    classificationVersion: { type: Number, default: undefined },
    aiClassificationVersion: { type: Number, default: undefined },

    description: {
        type: String,
        trim: true,
        maxlength: 500,
        required: true
    },

    merchant: {
        type: String,
        trim: true,
        maxlength: 150,
        default: null
    },

    date: {
        type: Date,
        required: true
    },

    datePrecision: {
        type: String,
        enum: ["DATE", "DATETIME"],
        default: "DATETIME"
    },


    // Financial source

    source: {
        type: String,
        enum: DISCOVERY_SOURCES,
        default: "MANUAL",
        required: true
    },

    sourceNamespace: {
        type: String,
        trim: true,
        maxlength: 256,
        default: null
    },

    sourceRecordId: {
        type: String,
        trim: true,
        maxlength: 256,
        default: null
    },

    referenceId: {
        type: String,
        trim: true,
        maxlength: 256,
        default: null
    },

    deduplicationKey: {
        type: String,
        trim: true,
        maxlength: 256
    },


    // Potential duplicate identification

    fingerprint: {
        type: String,
        trim: true,
        default: null
    },

    reviewStatus: {
        type: String,
        enum: [
            "ACCEPTED",
            "NEEDS_REVIEW",
            "DUPLICATE"
        ],
        default: "ACCEPTED"
    },

    reviewReason: {
        type: String,
        enum: [
            "POTENTIAL_DUPLICATE",
            "AMBIGUOUS_TIMESTAMP"
        ],
        default: null
    },

    // Original reviewReason stays unchanged for investigation.
    reviewResolution: {
        type: new mongoose.Schema({
            decision: { type: String, enum: ["ACCEPT", "MARK_DUPLICATE"], required: true },
            resolvedAt: { type: Date, required: true },
            duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", default: null }
        }, { _id: false }),
        default: undefined
    },

    // Transfer identification

    transferGroupId: {
        type: String,
        default: null
    },

    relatedWalletId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Wallet",
        default: null
    },


    // Balance information reported by financial source

    reportedBalancePaise: {
        type: Number,
        default: null,
        validate: {
            validator: (value) =>
                value === null || isValidPaise(value),
            message: "Invalid reported balance"
        }
    },

    reportedBalanceAsOf: {
        type: Date,
        default: null
    }

}, {
    timestamps: true
});


// Transaction history

transactionSchema.index({
    userId: 1,
    date: -1
});


// Paginated review queue (including resolved records).
transactionSchema.index({ userId: 1, reviewStatus: 1, date: -1, _id: -1 });

// Bounded candidate lookup by account, amount, direction and date.
transactionSchema.index({ userId: 1, walletId: 1, reviewStatus: 1, amountPaise: 1, direction: 1, date: -1 });

// Wallet-specific transaction history

transactionSchema.index({
    userId: 1,
    walletId: 1,
    date: -1
});


// Prevent confirmed duplicates

transactionSchema.index(
    {
        userId: 1,
        deduplicationKey: 1
    },
    {
        unique: true,
        partialFilterExpression: {
            deduplicationKey: {
                $type: "string"
            }
        }
    }
);

transactionSchema.index(
    {
        userId: 1,
        transferGroupId: 1,
        direction: 1
    },
    {
        name: "unique_transfer_direction",

        unique: true,

        partialFilterExpression: {
            transferGroupId: {
                $type: "string"
            }
        }
    }
);


// Find potential duplicates without rejecting genuine payments

transactionSchema.index({
    userId: 1,
    walletId: 1,
    fingerprint: 1
});


// Match related transfer transactions

transactionSchema.index({
    userId: 1,
    transferGroupId: 1
});


const Transaction = mongoose.model(
    "Transaction",
    transactionSchema
);

export default Transaction;


// import mongoose from "mongoose";

// const transactionSchema=new mongoose.Schema({
//     userId:{
//         type:mongoose.Schema.Types.ObjectId,
//         required:true,
//         ref:'User'
//     },
//     walletId:{
//         type:mongoose.Schema.Types.ObjectId,
//         required:true,
//         ref:'Wallet'
//     },
//     amount:{
//         type:Number,
//         required:[true,'Pease specify a transaction amount']
//     },
//     type:{
//         type:String,
//         enum:['income','expense','transfer'],
//         required:[true,'Please specify whether this is an income, expense or transfer']
//     },
//     category:{
//         type:String,
//         required:[true,'Please specify a category for insights'],
//         default:'General',
//         trim:true
//     },
//     description:{
//         type:String,
//         required:[true,'Please add a merchant or transaction description'],
//         trim:true
//     },
//     date:{
//         type:Date,
//         default:Date.now
//     },
//     isAutoFetched:{
//         type:Boolean,
//         default:false
//     },
//     isAutomated:{
//         type:Boolean,
//         default:false
//     },
//     referenceId:{
//         type:String,
//         trim:true
//     }
// },{timeseries:true})

// transactionSchema.index({userId:1, referenceId:1},{unique:true,sparse:true})

// const Transaction=mongoose.model('Transaction',transactionSchema)

// export default Transaction
