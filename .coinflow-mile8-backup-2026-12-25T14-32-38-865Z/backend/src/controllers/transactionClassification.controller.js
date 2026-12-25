import Transaction from "../models/Transaction.model.js";
import ClassificationRule from "../models/TransactionClassificationRule.model.js";
import { identifyMerchant } from "../services/categorisation.service.js";
import { validateClassification, withMerchantRule } from "../utils/classification.util.js";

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
export async function reclassifyLegacy(req,res){
    res.set("Cache-Control","no-store");
    if(!req.user?._id)return send(res,401,"Authentication required.");
    try{
        // Bounded batch; only untouched older statement entries. Preserve user
        // classification, adjustments, transfers, and resolved duplicate state.
        const filter={userId:req.user._id,source:"STATEMENT",type:"unclassified",classificationOrigin:{$exists:false},reviewStatus:{$ne:"DUPLICATE"}};
        const rows=await Transaction.find(filter).select("_id description direction").sort({_id:1}).limit(500).lean();
        const rules=await ClassificationRule.find({userId:req.user._id}).limit(1000).lean();
        if(!rows.length)return res.json({success:true,data:{processed:0,updated:0,more:false}});
        const writes=rows.map(row=>({updateOne:{filter:{...filter,_id:row._id},update:{$set:withMerchantRule(row.description,row.direction,rules)}}}));
        const result=await Transaction.bulkWrite(writes,{ordered:false});
        const more=Boolean(await Transaction.exists(filter));
        return res.json({success:true,data:{processed:rows.length,updated:result.modifiedCount,more}});
    }catch{return send(res,500,"Unable to classify older entries. Retry to continue.");}
}
