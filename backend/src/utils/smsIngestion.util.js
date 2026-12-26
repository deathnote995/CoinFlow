import {createHash} from "node:crypto";
import {isPositivePaise,isValidPaise} from "./money.util.js";
import {dateOnlyStart,indianDayBounds,parseUtcInstant} from "./statementIngestion.util.js";
import {getEffectiveThresholdPaise,isLiquidAccount} from "../services/balance.service.js";

export const SMS_BANKS={SBI:"State Bank of India",PNB:"Punjab National Bank"};
export const SMS_NAMESPACE="bank-sms-upi-v1";
export const SMS_MAX_AGE_MS=366*86400000;
export const digest=value=>createHash("sha256").update(value).digest("hex");
export const validObjectId=id=>typeof id==="string"&&/^[a-f0-9]{24}$/i.test(id);
export class CompanionError extends Error{
    constructor(message,status=400){super(message);this.status=status;}
}
export function normalizeSmsEvent(input,now=Date.now()){
    const fail=()=>{throw new CompanionError("Invalid or unsupported payment notification.");};
    if(!input||typeof input!=="object"||Array.isArray(input)||
        Object.keys(input).some(k=>!["bank","last4","direction","amountPaise","date","datePrecision","referenceId","counterparty","availableBalancePaise"].includes(k)))return fail();
    const {bank,last4,direction,amountPaise,date,datePrecision,referenceId}=input;
    if(typeof bank!=="string"||!Object.hasOwn(SMS_BANKS,bank)||typeof last4!=="string"||!/^\d{4}$/.test(last4)||
        !["CREDIT","DEBIT"].includes(direction)||!isPositivePaise(amountPaise)||amountPaise>10000000000000||
        !["DATE","DATETIME"].includes(datePrecision)||typeof referenceId!=="string"||!/^\d{12}$/.test(referenceId))return fail();
    // The currently supported adapters are precisely defined.
    if(bank==="SBI"&&(datePrecision!=="DATE"||direction!=="DEBIT")||
        bank==="PNB"&&(datePrecision!=="DATETIME"))return fail();
    let instant;try{instant=datePrecision==="DATE"?dateOnlyStart(date):parseUtcInstant(date);}catch{return fail();}
    if(instant.getTime()>now||instant.getTime()<now-SMS_MAX_AGE_MS)return fail();
    const avail=input.availableBalancePaise??null;
    if(avail!==null&&(!isValidPaise(avail)||bank!=="PNB"||datePrecision!=="DATETIME"||Math.abs(avail)>100000000000000))return fail();
    const counterparty=input.counterparty??"";
    // Do not permit raw message bodies, URLs, VPAs, telephone or account numbers.
    if(typeof counterparty!=="string"||counterparty.length>100||
        !/^[\p{L}\p{N} .&'-]*$/u.test(counterparty)||/\d{4,}/.test(counterparty))return fail();
    const day=new Date(instant.getTime()+330*60000).toISOString().slice(0,10);
    const eventKey=digest(JSON.stringify([SMS_NAMESPACE,bank,last4,day,referenceId,direction,amountPaise]));
    return {bank,last4,direction,amountPaise,date:instant,datePrecision,day,referenceId,
        description:"UPI"+(counterparty.trim()?" / "+counterparty.trim().replace(/\s+/g," "):" payment"),
        availableBalancePaise:avail,eventKey};
}
export function extractUpiReference(description,referenceId){
    // Only explicit UPI context permits comparing a 12-digit bank RRN.
    if(typeof description!=="string"||!/(?:^|[^a-z])UPI(?:[^a-z]|$)/i.test(description))return null;
    const m=description.match(/\bUPI\s*[/:-]\s*(?:(?:DR|CR)\s*[/:-]\s*)?(\d{12})(?!\d)/i);
    if(m)return m[1];
    return typeof referenceId==="string"&&/^\d{12}$/.test(referenceId)?referenceId:null;
}
export function strongSmsMatch(tx,event){
    const date=new Date(tx.date);
    if(!Number.isFinite(date.getTime()))return false;
    const {start,end}=indianDayBounds(event.date);
    return tx.reviewStatus==="ACCEPTED"&&tx.amountPaise===event.amountPaise&&tx.direction===event.direction&&date>=start&&date<=end&&
        extractUpiReference(tx.description,tx.referenceId)===event.referenceId;
}
export function smsTimestampReview(event,anchor){
    if(!anchor)return null; // ledger history is valid; balance remains unknown.
    if(event.datePrecision==="DATETIME")return event.date.getTime()===anchor.asOf.getTime()?"AMBIGUOUS_TIMESTAMP":null;
    const {start,end}=indianDayBounds(event.date);
    // Entire day before/after the anchor is safe; overlapping day is not.
    return start<=anchor.asOf&&end>anchor.asOf?"AMBIGUOUS_TIMESTAMP":null;
}
export function applyAvailableSnapshot(wallet,event){
    if(event.availableBalancePaise===null||event.datePrecision!=="DATETIME")return false;
    const old=wallet.availableBalanceAsOf&&new Date(wallet.availableBalanceAsOf);
    if(old&&event.date<=old)return false;
    wallet.availableBalancePaise=event.availableBalancePaise;
    wallet.availableBalanceAsOf=event.date;
    return true;
}
export function balanceObservation(wallet){
    const ledgerTime=wallet.balanceAsOf?new Date(wallet.balanceAsOf).getTime():-Infinity;
    const availTime=wallet.availableBalanceAsOf?new Date(wallet.availableBalanceAsOf).getTime():-Infinity;
    if(isValidPaise(wallet.availableBalancePaise)&&availTime>=ledgerTime&&Number.isFinite(availTime))
        return {amount:wallet.availableBalancePaise,asOf:availTime,basis:"LOW_AVAILABLE"};
    if(isValidPaise(wallet.curBalancePaise)&&Number.isFinite(ledgerTime))
        return {amount:wallet.curBalancePaise,asOf:ledgerTime,basis:"LOW_LEDGER"};
    return null;
}
// Persist the alert state on the wallet, not a per-device counter. First known
// low balance alerts once; recovery rearms it. Older events don't reset state.
export function nextSmsAlert(wallet,user,observation,changed){
    if(!changed||!observation||!wallet.isActive||!wallet.balanceAlertsEnabled||!isLiquidAccount(wallet.accType))return null;
    const previous=wallet.smsAlertState;
    const priorTime=previous?.asOf?new Date(previous.asOf).getTime():-Infinity;
    if(observation.asOf<priorTime)return null;
    const below=observation.amount<getEffectiveThresholdPaise(wallet,user);
    wallet.smsAlertState={below,asOf:new Date(observation.asOf)};
    return below&&!previous?.below?observation.basis:null;
}
