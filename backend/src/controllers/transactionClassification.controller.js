import Transaction from "../models/Transaction.model.js";
import ClassificationRule from "../models/TransactionClassificationRule.model.js";
import { identifyMerchant, CLASSIFIER_VERSION } from "../services/categorisation.service.js";
import { validateClassification, withMerchantRule } from "../utils/classification.util.js";

import { AI_CLASSIFIER_VERSION, localAiEnabled, classifyWithLocalAi } from "../services/localClassification.service.js";

const id=value=>typeof value==="string"&&/^[a-f0-9]{24}$/i.test(value);
const send=(res,status,message)=>res.status(status).json({success:false,message});
const scope=(req)=>({userId:req.user._id,type:{$nin:["transfer","adjustment"]},reviewStatus:{$ne:"DUPLICATE"}});
export async function updateClassification(req,res) {
    res.set("Cache-Control","no-store");
    if(!req.user?._id)return send(res,401,"Authentication required.");
    if(!id(req.params.transactionId)||!req.body||Object.keys(req.body).some(k=>!["type","category","remember"].includes(k))||
        req.body.remember!==undefined&&typeof req.body.remember!=="boolean")return send(res,400,"Invalid classification request.");
    try{
        let result;
        // Save the row and optional merchant rule atomically. No balance changes.
        await Transaction.db.transaction(async session=>{
            const filter={...scope(req),_id:req.params.transactionId};
            const tx=await Transaction.findOne(filter).session(session);
            if(!tx){result={status:404,message:"Editable transaction not found."};return;}
            const valid=validateClassification(req.body,tx.direction);
            if(!valid){result={status:400,message:"Choose a valid type and category for this direction."};return;}
            const merchant=identifyMerchant(tx.description);
            if(req.body.remember&&!merchant){result={status:400,message:"A reusable merchant could not be identified. Uncheck Remember and save this entry only."};return;}
            const updated=await Transaction.findOneAndUpdate(filter,{$set:{...valid,classificationOrigin:"USER"}},
                {new:true,runValidators:true,session}).select("_id category type classificationOrigin").lean();
            if(!updated){result={status:409,message:"Transaction changed; refresh and try again."};return;}
            if(req.body.remember){
                const rule={userId:req.user._id,merchant,direction:tx.direction};
                await ClassificationRule.updateOne(rule,{$set:valid,$setOnInsert:rule},{upsert:true,runValidators:true,session});
            }
            result={data:updated};
        });
        if(result.status)return send(res,result.status,result.message);
        return res.json({success:true,data:result.data});
    }catch{return send(res,500,"Unable to save classification. Please retry.");}
}
// Reprocess old automatic entries (including ones previously marked AUTO).
// Stable version markers prevent repeated work, and CAS write filters preserve
// user edits made while a batch is running. No balance or identity changes.
export function legacyClassificationFilter(userId) {
    return {userId,source:{$in:["STATEMENT","SMS"]},type:{$nin:["transfer","adjustment"]},
        classificationOrigin:{$nin:["USER","RULE","AI"]},classificationVersion:{$ne:CLASSIFIER_VERSION},
        reviewStatus:"ACCEPTED"};
}
export async function reclassifyLegacy(req,res){
    res.set("Cache-Control","no-store");
    if(!req.user?._id)return send(res,401,"Authentication required.");
    try{
        const filter=legacyClassificationFilter(req.user._id);
        const rows=await Transaction.find(filter).select("_id description direction type category classificationOrigin").sort({_id:1}).limit(500).lean();
        const rules=await ClassificationRule.find({userId:req.user._id}).limit(1000).lean();
        if(!rows.length)return res.json({success:true,data:{processed:0,updated:0,more:false,aiAvailable:localAiEnabled()}});
        const writes=rows.map(row=>{
            const next=withMerchantRule(row.description,row.direction,rules);
            // Preserve an existing explicit classification when new rules have
            // no stronger result. Never erase a historical known category.
            if(row.type!=="unclassified"&&(row.classificationOrigin!=="AUTO"||next.type==="unclassified")){
                return {updateOne:{filter:{...filter,_id:row._id},update:{$set:{classificationVersion:CLASSIFIER_VERSION,paymentChannel:next.paymentChannel}}}};
            }
            if(next.category==="General"&&row.category&&row.category!=="General"){
                return {updateOne:{filter:{...filter,_id:row._id},update:{$set:{classificationVersion:CLASSIFIER_VERSION,paymentChannel:next.paymentChannel}}}};
            }
            return {updateOne:{filter:{...filter,_id:row._id},update:{$set:next}}};
        });
        const result=await Transaction.bulkWrite(writes,{ordered:false});
        const more=Boolean(await Transaction.exists(filter));
        return res.json({success:true,data:{processed:rows.length,updated:result.modifiedCount,more,aiAvailable:localAiEnabled()}});
    }catch{return send(res,500,"Unable to classify older entries. Retry to continue.");}
}
const activeAi=new Set();
export async function classifyAmbiguous(req,res){
    res.set("Cache-Control","no-store");
    if(!req.user?._id)return send(res,401,"Authentication required.");
    if(!localAiEnabled())return send(res,503,"Local AI is disabled. Configure a local Ollama model first.");
    if(req.body?.consent!==true)return send(res,400,"Explicit consent required for local AI classification.");
    const key=String(req.user._id);
    if(activeAi.size>=2||activeAi.has(key))return send(res,429,"A local AI batch is already running. Try again shortly.");
    activeAi.add(key);
    try{
        const filter={userId:req.user._id,source:{$in:["STATEMENT","SMS"]},reviewStatus:"ACCEPTED",
            classificationOrigin:{$nin:["USER","RULE","AI"]},classificationVersion:CLASSIFIER_VERSION,
            aiClassificationVersion:{$ne:AI_CLASSIFIER_VERSION},$or:[
                {type:"unclassified",category:"General"},{type:"expense",category:"Other purchases"}
            ]};
        const rows=await Transaction.find(filter).select("_id description direction type category").sort({_id:1}).limit(8).lean();
        if(!rows.length)return res.json({success:true,data:{processed:0,updated:0,more:false}});
        const results=await classifyWithLocalAi(rows);
        const writes=rows.map((row,i)=>({updateOne:{filter:{...filter,_id:row._id},
            update:{$set:{aiClassificationVersion:AI_CLASSIFIER_VERSION,...(results[i]?{category:results[i],classificationOrigin:"AI"}:{})}}}}));
        await Transaction.bulkWrite(writes,{ordered:false});
        return res.json({success:true,data:{processed:rows.length,updated:results.filter(Boolean).length,more:Boolean(await Transaction.exists(filter))}});
    }catch(err){console.error("[local-ai]", {
    name: err?.name,
    message: err?.message,
    code: err?.code,
    cause: err?.cause?.message || err?.cause,
  });
        return send(res,503,"Local AI could not complete this batch. Existing classifications were preserved; retry when the model is available.");}
    finally{activeAi.delete(key);}
}
