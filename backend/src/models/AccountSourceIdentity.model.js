import mongoose from "mongoose";

const schema = new mongoose.Schema({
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
    source: {
        type: String,
        enum: ["STATEMENT"],
        required: true,
        immutable: true
    },
    sourceNamespace: {
        type: String,
        maxlength: 100,
        required: true,
        immutable: true
    },
    identityKey: {
        type: String,
        match: /^[a-f0-9]{64}$/,
        required: true,
        immutable: true
    }
}, { timestamps: true });

schema.index({ userId: 1, identityKey: 1 }, {
    unique: true,
    name: "unique_user_account_identity"
});
schema.index({ userId: 1, walletId: 1 });

export default mongoose.model("AccountSourceIdentity", schema);
