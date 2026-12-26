import mongoose from "mongoose";
import Wallet from "../models/Wallet.model.js";
import Transaction from "../models/Transaction.model.js";
import StatementImport from "../models/StatementImport.model.js";
import { resolveDiscoveredAccount } from "./accountDiscovery.service.js";
import { normalizeAccountEvidence, generateAccountIdentityKey, accountFamily } from "../utils/accountIdentity.util.js";
import { generateDeduplicationKey, generateTransactionFingerprint } from "../utils/hash.util.js";
import ClassificationRule from "../models/TransactionClassificationRule.model.js";
import { extractUpiReference, strongSmsMatch } from "../utils/smsIngestion.util.js";
import { withMerchantRule } from "../utils/classification.util.js";
import { getBalanceAnchor, calculateBalanceFromAnchor } from "./balance.service.js";
import {
    normalizeBatchId, normalizeRows, normalizeSnapshot, batchDigest,
    snapshotPlan, timestampReviewReason, indianDayBounds
} from "../utils/statementIngestion.util.js";

const isId = value => /^[a-f0-9]{24}$/i.test(String(value));

function sameRow(existing, row) {
    return existing.amountPaise === row.amountPaise &&
        existing.direction === row.direction &&
        existing.description === row.description &&
        (existing.referenceId ?? null) === row.referenceId &&
        (existing.reportedBalancePaise ?? null) === row.reportedBalancePaise &&
        existing.datePrecision === row.datePrecision &&
        new Date(existing.date).toISOString() === row.date;
}

function result(batch) {
    return {
        batchId: batch.batchId,
        status: batch.status,
        walletId: batch.walletId ? String(batch.walletId) : null,
        accountReview: batch.accountReview ?? null,
        summary: batch.summary ?? null
    };
}

// Internal only. The authenticated import adapter must validate its source,
// normalize statement records, and provide a reliable account ID and stable
// row identifiers. The caller must never pass the HTTP request body directly.
export async function processStatementBatch({
    userId, batchId, evidence, rows, closingBalance = null, decision = null, selectedWalletId = null, session
}) {
    if (!session?.inTransaction()) throw new Error("Active database transaction required.");
    if (!isId(userId)) throw new Error("Invalid user ID.");
    userId = String(userId).toLowerCase();
    batchId = normalizeBatchId(batchId);

    const account = selectedWalletId
        ? {source:"STATEMENT",sourceNamespace:"bank-statement-v1",stableAccountId:null,
            institutionCode:evidence?.institutionCode ?? null,accountLast4:evidence?.accountLast4 ?? null,
            accType:"BankAccount",institutionName:evidence?.institutionName ?? null}
        : normalizeAccountEvidence(evidence);
    if(selectedWalletId && !isId(selectedWalletId)) throw new Error("Invalid selected wallet.");
    if (account.source !== "STATEMENT") throw new Error("Only statement ingestion is enabled.");
    const normalizedRows = normalizeRows(rows);
    const snapshot = normalizeSnapshot(closingBalance, normalizedRows);

    // Discard raw stable ID from anything persisted or returned.
    const { stableAccountId, ...safeAccount } = account;
    const identityKey = generateAccountIdentityKey(userId, account);
    const safeEvidence = { ...safeAccount, identityKey, ...(selectedWalletId?{selectedWalletId:String(selectedWalletId)}:{}) };
    const payloadDigest = batchDigest({ account: safeEvidence, rows: normalizedRows, snapshot });

    let batch = await StatementImport.findOne({ userId, batchId }).session(session);
    if (batch && batch.payloadDigest !== payloadDigest) {
        throw new Error("Import batch ID already used with different data.");
    }
    if (batch?.status === "COMPLETED") return { ...result(batch), duplicateBatch: true };

    // Discovery and wallet locks are acquired within the same transaction.
    let discovery;
    if(selectedWalletId) {
        const selected = await Wallet.findOne({_id:selectedWalletId,userId,isActive:true}).session(session);
        if(!selected || accountFamily(selected.accType)!=="BANK" ||
            (account.institutionCode && selected.institutionCode && selected.institutionCode!==account.institutionCode) ||
            (account.accountLast4 && selected.accountLast4 && selected.accountLast4!==account.accountLast4))
            throw new Error("Selected wallet is not an eligible active account.");
        discovery={status:"LINKED",walletId:String(selected._id)};
    } else discovery = await resolveDiscoveredAccount({userId,evidence,decision,session});

    if (!batch) {
        batch = new StatementImport({
            userId, batchId, payloadDigest,
            accountEvidence: safeEvidence,
            snapshot,
            status: "ACCOUNT_REVIEW"
        });
    }

    if (discovery.status === "REVIEW_REQUIRED") {
        batch.status = "ACCOUNT_REVIEW";
        batch.pendingRows = normalizedRows;
        batch.accountReview = discovery;
        await batch.save({ session });

        // No transactions or balance modifications for unresolved accounts.
        return { ...result(batch), duplicateBatch: false };
    }

    // Serialize financial updates against single entries and transfers.
    const wallet = await Wallet.findOneAndUpdate(
        { _id: discovery.walletId, userId, isActive: true },
        { $inc: { __v: 1 } },
        { new: true, session }
    );
    if (!wallet) throw new Error("Active wallet not found.");

    // Take the latest reliable anchor, ignoring an older closing snapshot.
    const plan = snapshotPlan(wallet, getBalanceAnchor(wallet), snapshot);
    wallet.set(plan.updates);
    const anchor = getBalanceAnchor(wallet);

    const summary = {
        received: normalizedRows.length,
        inserted: 0,
        accepted: 0,
        needsReview: 0,
        duplicates: 0,
        snapshotStatus: plan.status
    };

    // Batch reads and writes instead of 3 network round-trips per row.
    // All checks and inserts remain under the wallet lock and DB transaction.
    const staged = normalizedRows.map(row => ({
        row,
        deduplicationKey: generateDeduplicationKey({walletId:wallet._id,source:"STATEMENT",
            sourceNamespace:account.sourceNamespace,sourceRecordId:row.sourceRecordId}),
        fingerprint:generateTransactionFingerprint({walletId:wallet._id,date:row.date,
            amountPaise:row.amountPaise,direction:row.direction,description:row.description})
    }));
    const merchantRules = await ClassificationRule.find({userId}).limit(1000).session(session).lean();
    const seen = new Map();
    const matchedSms = new Set();
    const toInsert = [];
    for(let i=0;i<staged.length;i+=100) {
        const chunk=staged.slice(i,i+100);
        const existing=await Transaction.find({userId,deduplicationKey:{$in:chunk.map(x=>x.deduplicationKey)}}).session(session).lean();
        const exact=new Map(existing.map(tx=>[tx.deduplicationKey,tx]));
        const filters=chunk.map(({row,fingerprint})=>{
            const {start,end}=indianDayBounds(new Date(row.date));
            return {amountPaise:row.amountPaise,direction:row.direction,$or:[
                {fingerprint}, {date:{$gte:start,$lte:end},...(row.datePrecision==="DATETIME"?{$or:[{datePrecision:"DATE"},{source:"SMS"}]}:{})},
                ...(row.referenceId?[{referenceId:row.referenceId}]:[])
            ]};
        });
        const candidates=await Transaction.find({userId,walletId:wallet._id,reviewStatus:{$ne:"DUPLICATE"},$or:filters})
            .select("amountPaise direction date datePrecision fingerprint referenceId description source reviewStatus").limit(10001).session(session).lean();
        if(candidates.length>10000) throw new Error("Too many potential duplicate candidates.");
        for(const {row,deduplicationKey,fingerprint} of chunk) {
            const previous=exact.get(deduplicationKey)??seen.get(deduplicationKey);
            if(previous) {
                if(!sameRow(previous,row)) throw new Error("Statement row ID conflicts with existing transaction data.");
                summary.duplicates++; continue;
            }
            const {start,end}=indianDayBounds(new Date(row.date));
            const rrn=extractUpiReference(row.description,row.referenceId);
            const smsMatch=rrn?candidates.filter(tx=>tx.source==="SMS"&&strongSmsMatch(tx,{...row,date:new Date(row.date),referenceId:rrn})):[];
            if(smsMatch.length===1&&!matchedSms.has(String(smsMatch[0]._id))){
                matchedSms.add(String(smsMatch[0]._id));summary.duplicates++;continue;
            }
            const duplicate=smsMatch.length>0||candidates.some(tx=>tx.amountPaise===row.amountPaise && tx.direction===row.direction&&
                (tx.fingerprint===fingerprint || (row.referenceId&&tx.referenceId===row.referenceId) ||
                (new Date(tx.date)>=start&&new Date(tx.date)<=end&&(row.datePrecision==="DATE"||tx.datePrecision==="DATE"))));
            const reviewReason=duplicate?"POTENTIAL_DUPLICATE":timestampReviewReason(row,anchor);
            const classified=withMerchantRule(row.description,row.direction,merchantRules);
            const classification=classified;
            const entry={...row,userId,walletId:wallet._id,currency:"INR",source:"STATEMENT",
                sourceNamespace:account.sourceNamespace,date:new Date(row.date),
                ...classification,
                deduplicationKey,fingerprint,reviewStatus:reviewReason?"NEEDS_REVIEW":"ACCEPTED",reviewReason};
            seen.set(deduplicationKey,entry);
            toInsert.push(entry);
            summary.inserted++;
            if(reviewReason) summary.needsReview++; else summary.accepted++;
        }
    }
    if(toInsert.length) await Transaction.insertMany(toInsert,{session,ordered:true});

    // Reconcile using the same logic as 6.2 and 6.3, once per batch.
    let accepted = [];
    if (anchor) {
        accepted = await Transaction.find({
            userId, walletId: wallet._id, reviewStatus: "ACCEPTED",
            $or: [{datePrecision:"DATETIME"},{datePrecision:"DATE",source:"SMS"}], date: { $gt: anchor.asOf }
        }).select("amountPaise direction date datePrecision reviewStatus source")
            .sort({ date: 1, _id: 1 }).session(session).lean();
    }
    wallet.set(calculateBalanceFromAnchor({ wallet, transactions: accepted }));
    wallet.lastSyncedAt = new Date();
    await wallet.save({ session });

    // Successful ledger rows remain in Transaction only; pending account rows
    // are removed to avoid storing the same transaction information twice.
    batch.walletId = wallet._id;
    batch.status = "COMPLETED";
    batch.pendingRows = undefined;
    batch.accountReview = null;
    batch.summary = {
        ...summary,
        curBalancePaise: wallet.curBalancePaise,
        balanceStatus: wallet.balanceStatus,
        balanceAsOf: wallet.balanceAsOf
    };
    await batch.save({ session });
    return { ...result(batch), duplicateBatch: false };
}

export async function ingestStatementBatch(input) {
    const session = await mongoose.startSession();
    let response;
    try {
        await session.withTransaction(async () => {
            response = await processStatementBatch({ ...input, session });
        }, {
            readPreference: "primary",
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        });
        return response;
    } finally {
        await session.endSession();
    }
}

