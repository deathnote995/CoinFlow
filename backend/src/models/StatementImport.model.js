import mongoose from "mongoose";

const schema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId, 
        ref: "User", 
        required: true, 
        immutable: true
    },
    batchId: { 
        type: String, 
        required: true, 
        immutable: true 
    },
    payloadDigest: { 
        type: String, 
        required: true, 
        immutable: true 
    },
    walletId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: "Wallet", 
        default: null 
    },
    status: { 
        type: String, 
        enum: ["ACCOUNT_REVIEW", "COMPLETED"], 
        required: true 
    },
    // Review data is normalized/sanitized by the internal ingestion service.
    // Never store the raw statement or raw stable account identifier here.
    accountEvidence: { 
        type: mongoose.Schema.Types.Mixed, 
        required: true 
    },
    pendingRows: { 
        type: [mongoose.Schema.Types.Mixed], 
        default: undefined 
    },
    snapshot: { 
        type: mongoose.Schema.Types.Mixed, 
        default: null 
    },
    accountReview: { 
        type: mongoose.Schema.Types.Mixed, 
        default: null 
    },
    summary: { 
        type: mongoose.Schema.Types.Mixed, 
        default: null 
    }
}, { timestamps: true });

schema.index(
    { 
        userId: 1, 
        batchId: 1 
    }, 
    { 
        unique: true, 
        name: "unique_user_statement_batch" 
    });
schema.index(
    { 
        userId: 1, 
        status: 1, 
        createdAt: -1 
    });

export default mongoose.model("StatementImport", schema);
