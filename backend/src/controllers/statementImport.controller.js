import { statementStage } from "../services/statementStage.service.js";
import { ingestStatementBatch } from "../services/statementIngestion.service.js";
import StatementImport from "../models/StatementImport.model.js";
import { StatementUploadError } from "../utils/statementUpload.util.js";

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function makeImportController({stage=statementStage,ingest=ingestStatementBatch,findCompleted=async(userId,batchId)=>
    StatementImport.findOne({userId,batchId,status:"COMPLETED"}).select("batchId status walletId summary").lean()}={}) {
    return async function confirmStatementImport(req,res) {
        res.set("Cache-Control","no-store");
        if(!req.user?._id) return res.status(401).json({success:false,message:"Authentication required."});
        const {importId,action,walletId}=req.body??{};
        const keys=Object.keys(req.body??{});
        if(typeof importId!=="string"||!uuid.test(importId)||!["CREATE","LINK"].includes(action)||
            (action==="LINK"&&(typeof walletId!=="string"||!/^[a-f0-9]{24}$/i.test(walletId)))||
            (action==="CREATE"&&walletId!==undefined)||keys.some(k=>!["importId","action","walletId"].includes(k)))
            return res.status(400).json({success:false,message:"Invalid statement confirmation."});
        const userId=req.user._id;
        let permit;
        try {
            try { permit=stage.acquire(userId,importId); }
            catch(err) {
                if(err.statusCode!==404) throw err;
                const receipt=await findCompleted(userId,importId);
                if(receipt) return res.json({success:true,data:{...receipt,duplicateBatch:true}});
                throw err;
            }
            const {entry}=permit;
            if(entry.receipt) return res.json({success:true,data:{...entry.receipt,duplicateBatch:true}});
            const {plan}=entry;
            const strong=Boolean(plan.evidence.stableAccountId);
            if(!strong&&action!=="LINK") throw new StatementUploadError("Select an existing bank account for this statement.",422);
            const result=await ingest({userId,batchId:importId,
                evidence:plan.evidence,rows:plan.rows,closingBalance:plan.closingBalance,
                ...(strong?{decision:{action,...(action==="LINK"?{walletId}:{})}}:{selectedWalletId:walletId})});
            if(result.status==="ACCOUNT_REVIEW") return res.status(409).json({success:false,message:"Account needs review. Upload again and select an eligible account.",data:result});
            permit.release(result);permit=null;
            return res.json({success:true,data:result});
        } catch(err) {
            const known=err instanceof StatementUploadError;
            const conflict=/^(Selected wallet|Selected account|Account identity is already|Conflicting reported balances|Statement row ID conflicts|Import batch ID already)/.test(err?.message??"");
            return res.status(known?err.statusCode:conflict?409:500).json({success:false,message:known||conflict?err.message:"Unable to complete import. Retry the same confirmation; no partial import is expected."});
        } finally {permit?.release();}
    };
}
export const confirmStatementImport=makeImportController();
