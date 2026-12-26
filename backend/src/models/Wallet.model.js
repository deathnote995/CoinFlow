
import mongoose from "mongoose";

import {
    ACCOUNT_TYPES,
    LIQUID_ACCOUNT_TYPES,
    DISCOVERY_SOURCES,
    BALANCE_STATUSES,
    ACCOUNT_IDENTITY_STATUSES
} from "../constants/finance.constants.js";

import {
    isValidPaise
} from "../utils/money.util.js";


const moneyField = () => ({
    type: Number,
    default: null,
    validate: {
        validator: (value) =>
            value === null || isValidPaise(value),
        message: "Amount must be stored as integer paise"
    }
});


const nonNegativeMoneyField = () => ({
    ...moneyField(),
    min: 0
});


const walletSchema = new mongoose.Schema({

    // Ownership

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },


    // Account identification

    accName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100
    },

    accType: {
        type: String,
        enum: ACCOUNT_TYPES,
        required: true
    },

    institutionCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 50,
        default: null
    },

    institutionName: {
        type: String,
        trim: true,
        maxlength: 100,
        default: null
    },

    accountLast4: {
        type: String,
        match: /^\d{4}$/,
        default: null
    },

    identityStatus: {
        type: String,
        enum: ACCOUNT_IDENTITY_STATUSES,
        default: "UNVERIFIED"
    },

    linkedWalletId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Wallet",
        default: null
    },


    // Monetary information

    currency: {
        type: String,
        enum: ["INR"],
        default: "INR"
    },

    openingBalancePaise: moneyField(),

    openingBalanceAsOf: {
        type: Date,
        default: null
    },

    curBalancePaise: moneyField(),

    reportedBalancePaise: moneyField(),

    reportedBalanceAsOf: {
        type: Date,
        default: null
    },

    // Available is a bank notification snapshot, never a ledger anchor.
    availableBalancePaise: moneyField(),
    availableBalanceAsOf: {type:Date,default:null},
    smsAlertState: {type:new mongoose.Schema({below:{type:Boolean,required:true},asOf:{type:Date,required:true}},{_id:false}),default:undefined},

    balanceStatus: {
        type: String,
        enum: BALANCE_STATUSES,
        default: "UNKNOWN"
    },

    balanceAsOf: {
        type: Date,
        default: null
    },


    // Discovery and synchronization

    discoverySource: {
        type: String,
        enum: DISCOVERY_SOURCES,
        default: "MANUAL",
        required: true
    },

    lastSyncedAt: {
        type: Date,
        default: null
    },


    // Balance alert preferences

    balanceAlertsEnabled: {
        type: Boolean,
        default: function () {
            return LIQUID_ACCOUNT_TYPES.includes(
                this.accType
            );
        }
    },

    balanceAlertThresholdPaise:
        nonNegativeMoneyField(),


    // Account lifecycle

    isActive: {
        type: Boolean,
        default: true
    },

    archivedAt: {
        type: Date,
        default: null
    },


    // Instrument-specific information

    metadata: {

        // FD and RD details

        principalAmountPaise:
            nonNegativeMoneyField(),

        interestRate: {
            type: Number,
            min: 0,
            default: null
        },

        startDate: {
            type: Date,
            default: null
        },

        maturityDate: {
            type: Date,
            default: null
        },

        maturityAmountPaise:
            nonNegativeMoneyField(),

        installmentAmountPaise:
            nonNegativeMoneyField(),


        // Credit card details

        creditLimitPaise:
            nonNegativeMoneyField(),

        statementAmountPaise:
            nonNegativeMoneyField(),

        statementDueDate: {
            type: Date,
            default: null
        },


        // Investment details

        sipAmountPaise:
            nonNegativeMoneyField(),

        sipFrequency: {
            type: String,
            enum: ["Monthly", "Weekly", "Daily"],
            default: null
        }
    }

}, {
    timestamps: true
});


// Active wallet retrieval

walletSchema.index({
    userId: 1,
    isActive: 1
});


// Account discovery and candidate matching

walletSchema.index({
    userId: 1,
    institutionCode: 1,
    accountLast4: 1,
    accType: 1
});


// Institution-wise grouping

walletSchema.index({
    userId: 1,
    institutionCode: 1
});


const Wallet = mongoose.model(
    "Wallet",
    walletSchema
);

export default Wallet;


// import mongoose from "mongoose";

// const walletSchema=new mongoose.Schema({
//     userId:{
//         type:mongoose.Schema.Types.ObjectId,
//         ref:'User',
//         required:true
//     },
//     accName:{
//         type:String,
//         required:[true,'Please add an account name'],
//         trim:true
//     },
//     accNumber:{
//         type:String,
//         required:[true,'Please add an account number'],
//         trim:true
//     },
//     curBalance:{
//         type:Number,
//         required:true,
//         default:0
//     },
//     accType:{
//         type:String,
//         enum:['Savings','Wallet','CreditCard','Current','Salary','Cash','MutualFund_SIP'],
//         default:'savings',
//         required:[true,'Please specify the account type']
//     },
//     isActive:{
//         type:Boolean,
//         default:true
//     },
//     metadata:{
//         interestRate:{type:Number},
//         maturityDate:{type:Date},
//         sipAmount:{type:Number},
//         sipFrequency:{type:String,enum:['Monthly','Weekly','Daily']}
//     }
// },{timestamps:true})

// const Wallet=mongoose.model('Wallet',walletSchema)

// export default Wallet