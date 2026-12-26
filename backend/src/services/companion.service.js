import mongoose from "mongoose";
import {randomBytes} from "node:crypto";
import User from "../models/User.model.js";
import Wallet from "../models/Wallet.model.js";
import Transaction from "../models/Transaction.model.js";
import CompanionDevice from "../models/CompanionDevice.model.js";
import CompanionAccount from "../models/CompanionAccount.model.js";
import SmsReceipt from "../models/SmsReceipt.model.js";
import ClassificationRule from "../models/TransactionClassificationRule.model.js";
import {accountFamily,isAccountCandidate} from "../utils/accountIdentity.util.js";
import {getBalanceAnchor,calculateBalanceFromAnchor} from "./balance.service.js";
import {indianDayBounds} from "../utils/statementIngestion.util.js";
import {generateDeduplicationKey,generateTransactionFingerprint} from "../utils/hash.util.js";
import {withMerchantRule} from "../utils/classification.util.js";
import {SMS_BANKS,SMS_NAMESPACE,CompanionError,digest,normalizeSmsEvent,validObjectId,strongSmsMatch,smsTimestampReview,applyAvailableSnapshot,balanceObservation,nextSmsAlert,extractUpiReference} from "../utils/smsIngestion.util.js";

const PAIR_TTL=5*60*1000;
const TOKEN_TTL=90*86400000;
const txOptions={readPreference:"primary",readConcern:{level:"snapshot"},writeConcern:{w:"majority"}};
const deny=()=>new CompanionError("Companion session invalid or expired. Pair again.",401);
async function atomic(fn){
    const session=await mongoose.startSession();
    try{return await session.withTransaction(()=>fn(session),txOptions);}
    finally{await session.endSession();}
}
async function lockUser(userId,session){
    return User.findOneAndUpdate({_id:userId,isEmailVerified:true},{$inc:{__v:1}},{new:true,session})
        .select("_id sessionVersion balanceAlertThreshold");
}
function assertSession(user,device){
    if(!user||(user.sessionVersion??0)!==device.sessionVersion)throw deny();
}
export function publicDevice(device){
    return {id:String(device._id),label:device.label,status:device.status,pairExpiresAt:device.pairExpiresAt??null,
        tokenExpiresAt:device.tokenExpiresAt??null,lastSeenAt:device.lastSeenAt??null,createdAt:device.createdAt};
}
export async function createPairing(userId,label){
    if(typeof label!=="string"||!label.trim()||label.trim().length>60||/[\x00-\x1f\x7f]/.test(label))
        throw new CompanionError("Enter a device name (1–60 characters).");
    return atomic(async session=>{
        const user=await lockUser(userId,session);if(!user)throw deny();
        // Discard stale pending invitations, never revoke an active device silently.
        await CompanionDevice.deleteMany({userId,status:"PENDING",pairExpiresAt:{$lte:new Date()}},{session});
        const count=await CompanionDevice.countDocuments({userId,sessionVersion:user.sessionVersion??0,status:{$in:["ACTIVE","PENDING"]}}).session(session);
        if(count>=5)throw new CompanionError("Maximum five active or pending devices. Revoke an old device first.",409);
        const code=randomBytes(16).toString("hex"),expiresAt=new Date(Date.now()+PAIR_TTL);
        const [device]=await CompanionDevice.create([{userId,label:label.trim(),status:"PENDING",sessionVersion:user.sessionVersion??0,pairDigest:digest(code),pairExpiresAt:expiresAt}],{session});
        return {device:publicDevice(device),code,expiresAt};
    });
}
export async function claimPairing(code){
    if(typeof code!=="string"||! /^[a-f0-9]{32}$/i.test(code))throw deny();
    const now=new Date();
    const invitation=await CompanionDevice.findOne({pairDigest:digest(code.toLowerCase()),status:"PENDING",pairExpiresAt:{$gt:now}});
    if(!invitation)throw deny();
    return atomic(async session=>{
        const user=await lockUser(invitation.userId,session);assertSession(user,invitation);
        const token=randomBytes(32).toString("hex"),expiresAt=new Date(Date.now()+TOKEN_TTL);
        const device=await CompanionDevice.findOneAndUpdate({_id:invitation._id,userId:invitation.userId,status:"PENDING",pairDigest:digest(code.toLowerCase()),pairExpiresAt:{$gt:new Date()},sessionVersion:user.sessionVersion??0},
            {$set:{status:"ACTIVE",tokenDigest:digest(token),tokenExpiresAt:expiresAt,lastSeenAt:new Date()},$unset:{pairDigest:"",pairExpiresAt:""}},
            {new:true,session});
        if(!device)throw deny();
        return {token,deviceId:String(device._id),label:device.label,expiresAt};
    });
}
export async function lookupDevice(token){
    if(typeof token!=="string"||! /^[a-f0-9]{64}$/.test(token))throw deny();
    const tokenDigest=digest(token);
    const device=await CompanionDevice.findOne({tokenDigest,status:"ACTIVE",tokenExpiresAt:{$gt:new Date()}});
    if(!device)throw deny();
    const user=await User.findOne({_id:device.userId,isEmailVerified:true}).select("_id sessionVersion");
    assertSession(user,device);
    return {id:device._id,userId:device.userId,tokenDigest,sessionVersion:device.sessionVersion};
}
async function lockDevice(auth,session){
    const user=await lockUser(auth.userId,session);
    const device=await CompanionDevice.findOneAndUpdate({_id:auth.id,userId:auth.userId,tokenDigest:auth.tokenDigest,status:"ACTIVE",tokenExpiresAt:{$gt:new Date()},sessionVersion:auth.sessionVersion},
        {$set:{lastSeenAt:new Date()}},{new:true,session});
    if(!device)throw deny();
    assertSession(user,device);
    return {device,user};
}
export async function listCompanion(user){
    const devices=await CompanionDevice.find({userId:user._id,sessionVersion:user.sessionVersion??0,status:{$in:["ACTIVE","PENDING"]}})
        .sort({createdAt:-1}).limit(5).lean();
    const activeIds=devices.filter(d=>d.status==="ACTIVE"&&d.tokenExpiresAt>new Date()).map(d=>d._id);
    const accounts=await CompanionAccount.find({userId:user._id,deviceId:{$in:activeIds}}).sort({createdAt:-1}).limit(100).lean();
    const wallets=await Wallet.find({userId:user._id,isActive:true}).select("_id accName accType institutionCode accountLast4").lean();
    return {devices:devices.map(publicDevice),accounts:accounts.map(a=>{
        const candidates=wallets.filter(w=>isAccountCandidate(w,{accType:"BankAccount",institutionCode:a.bank,accountLast4:a.last4}));
        const linked=wallets.find(w=>String(w._id)===String(a.walletId));
        return {id:String(a._id),deviceId:String(a.deviceId),bank:a.bank,bankName:SMS_BANKS[a.bank],last4:a.last4,
            status:a.status==="LINKED"&&linked?"LINKED":"PENDING",walletId:linked?String(linked._id):null,walletName:linked?.accName??null,
            candidates:candidates.map(w=>({id:String(w._id),name:w.accName,last4:w.accountLast4,bank:w.institutionCode}))};
    })};
}
export async function revokeDevice(userId,deviceId){
    if(!validObjectId(deviceId))throw new CompanionError("Invalid device ID.");
    const device=await CompanionDevice.findOneAndUpdate({_id:deviceId,userId,status:{$in:["ACTIVE","PENDING"]}},
        {$set:{status:"REVOKED",revokedAt:new Date()},$unset:{tokenDigest:"",pairDigest:"",pairExpiresAt:""}},{new:true});
    if(!device)throw new CompanionError("Device not found.",404);
    return {revoked:true};
}
export async function resolveSmsAccount(userId,accountId,decision){
    if(!validObjectId(accountId)||!decision||Object.keys(decision).some(k=>!["action","walletId"].includes(k))||
        !["LINK","CREATE"].includes(decision.action)||
        (decision.action==="LINK"?!validObjectId(decision.walletId):decision.walletId!==undefined))
        throw new CompanionError("Invalid account confirmation.");
    return atomic(async session=>{
        const user=await lockUser(userId,session);
        const account=await CompanionAccount.findOne({_id:accountId,userId}).session(session);
        if(!account)throw new CompanionError("Discovered account not found.",404);
        const device=await CompanionDevice.findOneAndUpdate({_id:account.deviceId,userId,status:"ACTIVE",tokenExpiresAt:{$gt:new Date()}},{$inc:{__v:1}},{new:true,session});
        if(!device)throw new CompanionError("Device isn't active.",409);
        assertSession(user,device);
        if(account.status==="LINKED"){
            const existing=await Wallet.findOne({_id:account.walletId,userId,isActive:true}).session(session);
            if(existing)throw new CompanionError("This account has already been linked.",409);
        }
        const evidence={accType:"BankAccount",institutionCode:account.bank,accountLast4:account.last4};
        let wallet;
        if(decision.action==="LINK"){
            wallet=await Wallet.findOne({_id:decision.walletId,userId,isActive:true}).session(session);
            if(!wallet||!isAccountCandidate(wallet,evidence))throw new CompanionError("Selected account does not match the detected bank account.");
            // Fill missing metadata only. Never claim strong identity from a mask.
            wallet.institutionCode=wallet.institutionCode||account.bank;
            wallet.institutionName=wallet.institutionName||SMS_BANKS[account.bank];
            wallet.accountLast4=wallet.accountLast4||account.last4;
        }else{
            wallet=new Wallet({userId,accName:SMS_BANKS[account.bank]+" •"+account.last4,accType:"BankAccount",
                institutionCode:account.bank,institutionName:SMS_BANKS[account.bank],accountLast4:account.last4,
                identityStatus:"UNVERIFIED",discoverySource:"SMS",balanceStatus:"UNKNOWN",currency:"INR"});
        }
        await wallet.save({session});
        account.walletId=wallet._id;account.status="LINKED";await account.save({session});
        return {walletId:String(wallet._id)};
    });
}
function responseFromReceipt(receipt,device,replay=false){
    return {status:receipt.status,replay,transactionId:String(receipt.transactionId),
        alert:String(receipt.alertDeviceId)===String(device._id)&&receipt.alert?{kind:receipt.alert,id:receipt.eventKey}:null};
}
function potentialDuplicate(tx,event){
    const ref=extractUpiReference(tx.description,tx.referenceId);
    if(ref&&ref!==event.referenceId)return false; // explicit distinct UPI references
    return ref===event.referenceId||tx.datePrecision==="DATE"||event.datePrecision==="DATE"||
        new Date(tx.date).getTime()===event.date.getTime();
}
export async function ingestSms(auth,input){
    const event=normalizeSmsEvent(input);
    return atomic(async session=>{
        const {device,user}=await lockDevice(auth,session);
        const userId=device.userId;
        let account=await CompanionAccount.findOne({userId,deviceId:device._id,bank:event.bank,last4:event.last4}).session(session);
        if(!account){
            // Bound weak discoveries. A mask never auto-links to a ledger.
            const count=await CompanionAccount.countDocuments({userId,deviceId:device._id}).session(session);
            if(count>=20)throw new CompanionError("Too many discovered accounts on this device.",409);
            [account]=await CompanionAccount.create([{userId,deviceId:device._id,bank:event.bank,last4:event.last4,status:"PENDING"}],{session});
        }
        if(account.status!=="LINKED")return {status:"NEEDS_ACCOUNT",bank:event.bank,last4:event.last4};
        const wallet=await Wallet.findOneAndUpdate({_id:account.walletId,userId,isActive:true},{$inc:{__v:1}},{new:true,session});
        if(!wallet||accountFamily(wallet.accType)!=="BANK"||wallet.institutionCode!==event.bank||wallet.accountLast4!==event.last4){
            account.status="PENDING";account.walletId=null;await account.save({session});
            return {status:"NEEDS_ACCOUNT",bank:event.bank,last4:event.last4};
        }
        const receiptFilter={userId,walletId:wallet._id,eventKey:event.eventKey};
        const previous=await SmsReceipt.findOne(receiptFilter).session(session);
        if(previous)return responseFromReceipt(previous,device,true);
        const anchor=getBalanceAnchor(wallet);
        const {start,end}=indianDayBounds(event.date);
        const candidates=await Transaction.find({userId,walletId:wallet._id,amountPaise:event.amountPaise,direction:event.direction,
            reviewStatus:{$ne:"DUPLICATE"},date:{$gte:start,$lte:end}}).limit(201).session(session).lean();
        if(candidates.length>200)throw new CompanionError("Too many matching transactions; retry after reviewing your ledger.",409);
        const strong=candidates.filter(tx=>["STATEMENT","SMS"].includes(tx.source)&&strongSmsMatch(tx,event));
        let transaction,status,changed=false;
        const oldBalance=wallet.curBalancePaise,oldAsOf=wallet.balanceAsOf?.getTime();
        if(strong.length===1){
            transaction=strong[0];status="DUPLICATE";
            // Same bank reference and date/amount/direction: no second ledger entry.
            changed=applyAvailableSnapshot(wallet,event);
        }else{
            const reviewReason=strong.length>1||candidates.some(tx=>potentialDuplicate(tx,event))?"POTENTIAL_DUPLICATE":smsTimestampReview(event,anchor);
            const rules=await ClassificationRule.find({userId}).limit(1000).session(session).lean();
            const classified=withMerchantRule(event.description,event.direction,rules);
            transaction=new Transaction({userId,walletId:wallet._id,currency:"INR",source:"SMS",sourceNamespace:SMS_NAMESPACE,
                sourceRecordId:event.eventKey,referenceId:event.referenceId,amountPaise:event.amountPaise,direction:event.direction,
                date:event.date,datePrecision:event.datePrecision,description:event.description,...classified,paymentChannel:"UPI",
                deduplicationKey:generateDeduplicationKey({walletId:wallet._id,source:"SMS",sourceNamespace:SMS_NAMESPACE,sourceRecordId:event.eventKey}),
                fingerprint:generateTransactionFingerprint({walletId:wallet._id,date:event.date,description:event.description,amountPaise:event.amountPaise,direction:event.direction}),
                reviewStatus:reviewReason?"NEEDS_REVIEW":"ACCEPTED",reviewReason});
            await transaction.save({session});
            status=transaction.reviewStatus;
            // A pending duplicate must not update either balance or alert state.
            if(status==="ACCEPTED"){
                changed=applyAvailableSnapshot(wallet,event);
                const accepted=anchor?await Transaction.find({userId,walletId:wallet._id,reviewStatus:"ACCEPTED",
                    $or:[{datePrecision:"DATETIME"},{datePrecision:"DATE",source:"SMS"}],date:{$gt:anchor.asOf}})
                    .select("amountPaise direction date datePrecision reviewStatus source").session(session).lean():[];
                wallet.set(calculateBalanceFromAnchor({wallet,transactions:accepted}));
                changed=changed||oldBalance!==wallet.curBalancePaise||oldAsOf!==wallet.balanceAsOf?.getTime();
            }
        }
        wallet.lastSyncedAt=new Date();
        const alert=nextSmsAlert(wallet,user,balanceObservation(wallet),changed);
        await wallet.save({session});
        const [receipt]=await SmsReceipt.create([{...receiptFilter,transactionId:transaction._id,status,alert,alertDeviceId:alert?device._id:null}],{session});
        return responseFromReceipt(receipt,device);
    });
}
