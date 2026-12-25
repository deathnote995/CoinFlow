import { makeDateFilters } from "./ledger.js";

const DAY=86400000;
const toCalendar=instant=>new Date(new Date(instant).getTime()+330*60000).toISOString().slice(0,10);
const utcCalendar=day=>new Date(day+"T00:00:00Z");
const calendarString=d=>d.toISOString().slice(0,10);
const shift=(day,days)=>calendarString(new Date(utcCalendar(day).getTime()+days*DAY));
function validCalendar(value) {
    return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
        Number.isFinite(utcCalendar(value).getTime())&&calendarString(utcCalendar(value))===value;
}
export function analyticsBounds(range,now=Date.now()) {
    const today=toCalendar(now);
    switch(range.preset){
        case "all":return {start:"",end:""};
        case "this-week":return {start:shift(today,-((utcCalendar(today).getUTCDay()+6)%7)),end:today};
        case "this-month":return {start:today.slice(0,7)+"-01",end:today};
        case "this-year":return {start:today.slice(0,4)+"-01-01",end:today};
        case "last-30":return {start:shift(today,-29),end:today};
        case "last-90":return {start:shift(today,-89),end:today};
        case "last-month":{
            const first=today.slice(0,7)+"-01";
            const end=shift(first,-1);
            return {start:end.slice(0,7)+"-01",end};
        }
        case "custom":
            if(!validCalendar(range.startDate)||!validCalendar(range.endDate)||range.startDate>range.endDate)
                throw new Error("Select a valid start and end date.");
            return {start:range.startDate,end:range.endDate};
        default:throw new Error("Invalid date preset.");
    }
}
export function analyticsFilters(range,walletId="",granularity="auto",now=Date.now()){
    const {start,end}=analyticsBounds(range,now);
    const days=start?(utcCalendar(end)-utcCalendar(start))/DAY+1:Infinity;
    const auto=days<=45?"day":days<=112?"week":days<=1095?"month":"year";
    const options=allowedGranularities({start,end});
    const unit=granularity==="auto"?auto:options.includes(granularity)?granularity:auto;
    return {...makeDateFilters(start,end),...(walletId?{walletId}:{}),granularity:unit};
}
export function allowedGranularities({start,end}){
    if(!start)return ["month","year"];
    const days=(utcCalendar(end)-utcCalendar(start))/DAY+1;
    return Object.entries({day:1,week:7,month:28,year:365}).filter(([,min])=>Math.ceil(days/min)+1<=400).map(([unit])=>unit);
}
const indianInteger=new Intl.NumberFormat("en-IN");
export function formatExactPaise(value){
    if(typeof value!=="string"||! /^-?\d+$/.test(value))return "Unavailable";
    const n=BigInt(value);
    const abs=n<0n?-n:n;
    return (n<0n?"−":"")+"₹"+indianInteger.format(abs/100n)+"."+String(abs%100n).padStart(2,"0");
}
export function percentOf(value,total) {
    const n=BigInt(value),den=BigInt(total);
    return den>0n?Number(n*1000n/den)/10:0;
}
function floorPeriod(day,unit){
    const d=utcCalendar(day);
    if(unit==="week")return shift(day,-((d.getUTCDay()+6)%7));
    if(unit==="month")return day.slice(0,7)+"-01";
    if(unit==="year")return day.slice(0,4)+"-01-01";
    return day;
}
function advancePeriod(day,unit){
    const d=utcCalendar(day);
    if(unit==="day"||unit==="week")return shift(day,unit==="day"?1:7);
    if(unit==="month")d.setUTCMonth(d.getUTCMonth()+1);
    else d.setUTCFullYear(d.getUTCFullYear()+1);
    return calendarString(d);
}
// Zero-fill missing periods for accurate time spacing. All-time uses observed
// endpoints. Bound the expanded series as well as the API's result.
export function completeTrend(trend,bounds,unit){
    if(!trend.length&&!bounds.start)return {rows:[],sparse:false};
    const start=floorPeriod(bounds.start||trend[0].period,unit);
    const end=floorPeriod(bounds.end||trend.at(-1).period,unit);
    const byPeriod=new Map(trend.map(row=>[row.period,row]));
    const result=[];
    for(let period=start;period<=end;period=advancePeriod(period,unit)){
        if(result.length>=400)return {rows:trend,sparse:true};
        result.push(byPeriod.get(period)??{period,incomePaise:"0",expensePaise:"0",refundPaise:"0",...(trend.some(r=>r.movementDebitPaise!==undefined)?{movementDebitPaise:"0",movementCreditPaise:"0"}:{})});
    }
    return {rows:result,sparse:false};
}
export function periodLabel(period,unit){
    const format=unit==="year"?{year:"numeric"}:unit==="month"?{month:"short",year:"2-digit"}:{day:"numeric",month:"short",year:"2-digit"};
    return new Intl.DateTimeFormat("en-IN",{...format,timeZone:"UTC"}).format(utcCalendar(period));
}
export const SUMMARY_AMOUNT_FIELDS=["incomePaise","expensePaise","refundPaise","netExpensePaise","classifiedNetPaise","unclassifiedDebitPaise","unclassifiedCreditPaise"];
export const SUMMARY_COUNT_FIELDS=["acceptedCount","unclassifiedCount","transferLegCount","adjustmentCount","pendingCount","duplicateCount","invalidCount"];
export function validateAnalyticsResponse(response) {
    const data=response?.data;
    const unsigned=v=>typeof v==="string"&&/^\d+$/.test(v)&&v.length<=34;
    const signed=v=>typeof v==="string"&&/^-?\d+$/.test(v)&&v.length<=35;
    const count=v=>Number.isSafeInteger(v)&&v>=0;
    const s=data?.summary;
    if(response?.success!==true||!s||data.timezone!=="Asia/Kolkata"||!["day","week","month","year"].includes(data.filters?.granularity)||
        !SUMMARY_AMOUNT_FIELDS.every(k=>["netExpensePaise","classifiedNetPaise"].includes(k)?signed(s[k]):unsigned(s[k]))||
        !SUMMARY_COUNT_FIELDS.every(k=>count(s[k]))||
        !Array.isArray(data.trend)||data.trend.length>400||
        !data.trend.every((row,i)=>validCalendar(row.period)&&(!i||row.period>data.trend[i-1].period)&&["incomePaise","expensePaise","refundPaise"].every(k=>unsigned(row[k])))||
        !["categories","accounts"].every(k=>Array.isArray(data[k])&&data[k].length<=12&&data[k].every(row=>typeof row.id==="string"&&unsigned(row.amountPaise)&&count(row.count)))||
        !unsigned(data.categoryOtherPaise)||!unsigned(data.accountOtherPaise))
        throw new Error("Invalid analytics response.");
    // Movement series is a separate view, never silently relabelled income or expense.
    if(!["movementDebitPaise","movementCreditPaise"].every(k=>unsigned(s[k]))||!signed(s.movementNetPaise)||!count(s.unresolvedCount)||
        !data.trend.every(row=>unsigned(row.movementDebitPaise)&&unsigned(row.movementCreditPaise))||
        !["debitCategories","debitAccounts"].every(k=>Array.isArray(data[k])&&data[k].length<=12&&data[k].every(row=>typeof row.id==="string"&&unsigned(row.amountPaise)&&count(row.count)))||
        !unsigned(data.debitCategoryOtherPaise)||!unsigned(data.debitAccountOtherPaise))throw new Error("Invalid movement analytics response. Restart the updated backend.");
    return data;
}
