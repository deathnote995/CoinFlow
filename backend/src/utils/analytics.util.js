// Read-only analytics over the canonical accepted, INR, integer-paise ledger.
// Decimal128 accumulators avoid floating-point sums and BigInt handles formatting.
import mongoose from "mongoose";

export const BANK_TIMEZONE = "Asia/Kolkata";
export const TREND_LIMIT = 400;
const units = ["day", "week", "month", "year"];
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

export class AnalyticsInputError extends Error {
    constructor(message) { super(message); this.status = 400; }
}
function timestamp(value) {
    // Match the transaction-history contract: explicit offset, strict calendar,
    // inclusive start / exclusive end. UTC date ISO strings are supported.
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
        throw new AnalyticsInputError("Use valid ISO timestamps with a timezone.");
    const day = value.slice(0,10);
    const calendar = new Date(day+"T00:00:00Z");
    const parsed = new Date(value);
    if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0,10)!==day ||
        !Number.isFinite(parsed.getTime()) || Number(value.slice(11,13))>23)
        throw new AnalyticsInputError("Invalid analytics date.");
    return parsed;
}
const oid = value => typeof value==="string" && /^[a-f0-9]{24}$/i.test(value);
export function parseAnalyticsFilters(query, userId) {
    if (!oid(String(userId))) throw new AnalyticsInputError("Invalid account context.");
    const allowed = ["walletId","startDate","endDate","month","granularity"];
    if (Object.keys(query).some(key=>!allowed.includes(key)))
        throw new AnalyticsInputError("Unsupported analytics filter.");
    let {walletId,startDate,endDate,month,granularity}=query;
    if (walletId!==undefined && !oid(walletId)) throw new AnalyticsInputError("Invalid wallet ID.");
    if (month!==undefined) {
        if (startDate!==undefined||endDate!==undefined||typeof month!=="string"||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
            throw new AnalyticsInputError("Use YYYY-MM for month or choose a date range.");
        startDate=month+"-01T00:00:00+05:30";
        const next=new Date(month+"-01T00:00:00Z");
        next.setUTCMonth(next.getUTCMonth()+1);
        endDate=next.toISOString().slice(0,10)+"T00:00:00+05:30";
    }
    if ((startDate===undefined)!==(endDate===undefined)) throw new AnalyticsInputError("Select both dates or all time.");
    const start=startDate===undefined?null:timestamp(startDate);
    const end=endDate===undefined?null:timestamp(endDate);
    if (start&&start>=end) throw new AnalyticsInputError("End date must follow start date.");
    const days=start?(end-start)/86400000:Infinity;
    if (granularity===undefined||granularity==="auto") granularity=days<=45?"day":days<=112?"week":days<=1095?"month":"year";
    if (!units.includes(granularity)) throw new AnalyticsInputError("Choose day, week, month or year.");
    // Limit trend output before DB execution for finite ranges. Actual bucket
    // count is also checked after aggregation, including all-time requests.
    const minimumDays={day:1,week:7,month:28,year:365}[granularity];
    if (start&&Math.ceil(days/minimumDays)+1>TREND_LIMIT)
        throw new AnalyticsInputError("Choose a wider trend interval or shorter date range.");
    if (!start && !["month","year"].includes(granularity))
        throw new AnalyticsInputError("Choose a date range for daily or weekly trends.");
    const match={userId:new mongoose.Types.ObjectId(String(userId))};
    if(walletId)match.walletId=new mongoose.Types.ObjectId(walletId);
    if(start)match.date={$gte:start,$lt:end};
    return {match,filters:{walletId:walletId??null,startDate:start?.toISOString()??null,endDate:end?.toISOString()??null,granularity}};
}

const isType = type => ({$eq:["$type",type]});
const isDirection = direction => ({$eq:["$direction",direction]});
const movement={$in:["$type",["income","expense","refund","unclassified"]]};
const movementDebit={$and:[movement,isDirection("DEBIT")]};
const movementCredit={$and:[movement,isDirection("CREDIT")]};
const money = condition => ({$sum:{$cond:[condition,"$_analysisAmount",0]}});
function classifiedTotals() {
    return {
        incomePaise:money(isType("income")),
        expensePaise:money(isType("expense")),
        refundPaise:money(isType("refund")),
        unclassifiedDebitPaise:money({$and:[isType("unclassified"),isDirection("DEBIT")]}),
        unclassifiedCreditPaise:money({$and:[isType("unclassified"),isDirection("CREDIT")]}),
        unclassifiedCount:{$sum:{$cond:[isType("unclassified"),1,0]}},
        transferLegCount:{$sum:{$cond:[isType("transfer"),1,0]}},
        adjustmentCount:{$sum:{$cond:[isType("adjustment"),1,0]}},
        unresolvedCount:{$sum:{$cond:[{$and:[isType("unclassified"),{$in:[{$ifNull:["$category","General"]},["","General"]]},{$ne:[{$ifNull:["$classificationOrigin","AUTO"]},"USER"]}]},1,0]}},
        acceptedCount:{$sum:1}
    };
}
const valid = {$match:{_analyticsValid:true,_analyticsStatus:"ACCEPTED"}};
const expense = {$match:{type:"expense"}};
// For unknown purposes, use channel as a descriptive label, not a made-up
// spending category. Manual corrections and established purpose take priority.
const debitCategory={$cond:[
    {$and:[isType("unclassified"),{$in:[{$ifNull:["$category","General"]},["","General"]]}]},
    {$concat:[{$switch:{branches:[
        {case:{$eq:["$paymentChannel","UPI"]},then:"UPI"},
        {case:{$eq:["$paymentChannel","CARD"]},then:"Card"},
        {case:{$eq:["$paymentChannel","BANK_TRANSFER"]},then:"Bank transfer"},
        {case:{$eq:["$paymentChannel","ATM_CASH"]},then:"ATM / cash"},
        {case:{$eq:["$paymentChannel","AUTO_DEBIT"]},then:"Automatic debit"},
        {case:{$eq:["$paymentChannel","CHEQUE"]},then:"Cheque"},
        {case:{$eq:["$paymentChannel","BANK_ADJUSTMENT"]},then:"Bank entry"}
    ],default:"Other"}}," · unspecified"]},
    {$cond:[{$eq:[{$type:"$category"},"string"]},{$ifNull:["$category","General"]},"General"]}
]};

export function buildAnalyticsPipeline(match,granularity) {
    const trunc={date:"$date",unit:granularity,timezone:BANK_TIMEZONE,...(granularity==="week"?{startOfWeek:"monday"}:{})};
    return [
        {$match:match},
        // Convert safe integer paise to long first, then Decimal128 for exact
        // aggregation. Invalid historical or malformed records are flagged.
        {$set:{_analyticsStatus:{$ifNull:["$reviewStatus","UNKNOWN"]},_analysisLong:{$convert:{input:"$amountPaise",to:"long",onError:null,onNull:null}}}},
        {$set:{_analyticsValid:{$and:[
            {$eq:["$currency","INR"]},
            {$eq:[{$type:"$date"},"date"]},
            {$isNumber:"$amountPaise"},
            {$ne:["$_analysisLong",null]},
            {$eq:["$amountPaise","$_analysisLong"]},
            {$gt:["$_analysisLong",0]},{$lte:["$_analysisLong",MAX_SAFE]},
            {$or:[
                {$and:[isDirection("CREDIT"),{$in:["$type",["income","refund"]]}]},
                {$and:[isDirection("DEBIT"),isType("expense")]},
                {$and:[{$in:["$direction",["DEBIT","CREDIT"]]},{$in:["$type",["transfer","adjustment","unclassified"]]}]}
            ]}
        ]},_analysisAmount:{$toDecimal:"$_analysisLong"}}},
        {$facet:{
            summary:[valid,{$group:{_id:null,...classifiedTotals()}}],
            // Count ledger rows, not logical transfers, for exclusion disclosure.
            quality:[{$group:{_id:null,
                pendingCount:{$sum:{$cond:[{$eq:["$_analyticsStatus","NEEDS_REVIEW"]},1,0]}},
                duplicateCount:{$sum:{$cond:[{$eq:["$_analyticsStatus","DUPLICATE"]},1,0]}},
                invalidCount:{$sum:{$cond:[{$and:[{$not:[{$in:["$_analyticsStatus",["NEEDS_REVIEW","DUPLICATE"]]}]},{$or:[{$ne:["$_analyticsStatus","ACCEPTED"]},{$ne:["$_analyticsValid",true]}]}]},1,0]}}
            }}],
            trend:[valid,{$match:{type:{$in:["income","expense","refund","unclassified"]}}},
                {$group:{_id:{$dateToString:{date:{$dateTrunc:trunc},format:"%Y-%m-%d",timezone:BANK_TIMEZONE}},
                    incomePaise:money(isType("income")),expensePaise:money(isType("expense")),refundPaise:money(isType("refund")),movementDebitPaise:money(movementDebit),movementCreditPaise:money(movementCredit)}},
                {$sort:{_id:1}},{$limit:TREND_LIMIT+1}],
            categories:[valid,expense,
                {$group:{_id:{$cond:[{$eq:[{$type:"$category"},"string"]},{$ifNull:["$category","General"]},"General"]},amountPaise:{$sum:"$_analysisAmount"},count:{$sum:1}}},
                {$sort:{amountPaise:-1,_id:1}},{$limit:12}],
            accounts:[valid,expense,{$group:{_id:"$walletId",amountPaise:{$sum:"$_analysisAmount"},count:{$sum:1}}},
                {$sort:{amountPaise:-1,_id:1}},{$limit:12}],
            debitCategories:[valid,{$match:{type:{$in:["expense","unclassified"]},direction:"DEBIT"}},
                {$group:{_id:debitCategory,amountPaise:{$sum:"$_analysisAmount"},count:{$sum:1}}},
                {$sort:{amountPaise:-1,_id:1}},{$limit:12}],
            debitAccounts:[valid,{$match:{type:{$in:["expense","unclassified"]},direction:"DEBIT"}},
                {$group:{_id:"$walletId",amountPaise:{$sum:"$_analysisAmount"},count:{$sum:1}}},
                {$sort:{amountPaise:-1,_id:1}},{$limit:12}]
        }}
    ];
}
function exact(value=0) {
    const str=String(value);
    if (!/^\d+$/.test(str)) throw new Error("Invalid analytics amount returned by database.");
    return BigInt(str);
}
const asString = value => exact(value).toString();
const count = value => {
    const n=Number(value??0);
    if(!Number.isSafeInteger(n)||n<0)throw new Error("Invalid analytics count.");
    return n;
};
export function normalizeAnalytics(facet={},filters) {
    const stats=facet.summary?.[0]??{};
    const quality=facet.quality?.[0]??{};
    const income=exact(stats.incomePaise),expense=exact(stats.expensePaise),refund=exact(stats.refundPaise);
    const breakdown=rows=>(rows??[]).map(row=>({id:String(row._id??"General"),amountPaise:asString(row.amountPaise),count:count(row.count)}));
    const categories=breakdown(facet.categories);
    const accounts=breakdown(facet.accounts);
    const remaining=rows=>expense-rows.reduce((total,row)=>total+BigInt(row.amountPaise),0n);
    const categoryOther=remaining(categories),accountOther=remaining(accounts);
    const movementDebit=expense+exact(stats.unclassifiedDebitPaise);
    const movementCredit=income+refund+exact(stats.unclassifiedCreditPaise);
    const debitCategories=breakdown(facet.debitCategories);
    const debitAccounts=breakdown(facet.debitAccounts);
    const debitRemainder=rows=>movementDebit-rows.reduce((total,row)=>total+BigInt(row.amountPaise),0n);
    const debitCategoryOther=debitRemainder(debitCategories),debitAccountOther=debitRemainder(debitAccounts);
    if(debitCategoryOther<0n||debitAccountOther<0n)throw new Error("Inconsistent debit totals.");
    if(categoryOther<0n||accountOther<0n)throw new Error("Inconsistent analytics totals.");
    if((facet.trend?.length??0)>TREND_LIMIT)throw new AnalyticsInputError("Too many trend periods. Choose a shorter range or wider interval.");
    return {
        filters,timezone:BANK_TIMEZONE,
        summary:{
            incomePaise:income.toString(),expensePaise:expense.toString(),refundPaise:refund.toString(),
            netExpensePaise:(expense-refund).toString(),
            classifiedNetPaise:(income-expense+refund).toString(),
            unclassifiedDebitPaise:asString(stats.unclassifiedDebitPaise),unclassifiedCreditPaise:asString(stats.unclassifiedCreditPaise),
            movementDebitPaise:movementDebit.toString(),movementCreditPaise:movementCredit.toString(),
            movementNetPaise:(movementCredit-movementDebit).toString(),unresolvedCount:count(stats.unresolvedCount),
            acceptedCount:count(stats.acceptedCount),unclassifiedCount:count(stats.unclassifiedCount),
            transferLegCount:count(stats.transferLegCount),adjustmentCount:count(stats.adjustmentCount),
            pendingCount:count(quality.pendingCount),duplicateCount:count(quality.duplicateCount),invalidCount:count(quality.invalidCount)
        },
        trend:(facet.trend??[]).map(row=>({period:String(row._id),incomePaise:asString(row.incomePaise),expensePaise:asString(row.expensePaise),refundPaise:asString(row.refundPaise),movementDebitPaise:asString(row.movementDebitPaise),movementCreditPaise:asString(row.movementCreditPaise)})),
        categories,categoryOtherPaise:categoryOther.toString(),accounts,accountOtherPaise:accountOther.toString(),
        debitCategories,debitAccounts,debitCategoryOtherPaise:debitCategoryOther.toString(),debitAccountOtherPaise:debitAccountOther.toString()
    };
}
