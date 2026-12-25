import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import mongoose from "mongoose";
import {AnalyticsInputError, parseAnalyticsFilters,buildAnalyticsPipeline,normalizeAnalytics} from "../src/utils/analytics.util.js";
import {createAnalyticsController} from "../src/controllers/analytics.controller.js";
const user="a".repeat(24),wallet="b".repeat(24);
const start="2026-11-30T18:30:00.000Z",end="2026-12-31T18:30:00.000Z";
const dec=value=>mongoose.Types.Decimal128.fromString(value);

test("authenticated ObjectId scope, IST month, exclusive end and interval",()=>{
    const {match,filters}=parseAnalyticsFilters({walletId:wallet,month:"2026-12"},user);
    assert.equal(String(match.userId),user);
    assert.equal(String(match.walletId),wallet);
    assert.equal(match.date.$gte.toISOString(),start);
    assert.equal(match.date.$lt.toISOString(),end);
    assert.deepEqual(filters,{walletId:wallet,startDate:start,endDate:end,granularity:"day"});
    assert.equal(parseAnalyticsFilters({},user).filters.granularity,"year");
});
test("rejects malformed ranges, injection, unauthorized scope overrides and oversized buckets",()=>{
    for(const query of [
        {walletId:{$ne:null}},{walletId:"bad"},{userId:"b".repeat(24)},
        {month:"2026-13"},{month:["2026-12"]},{month:"2026-12",startDate:start,endDate:end},
        {startDate:start},{startDate:end,endDate:start},{startDate:"2026-02-30T00:00:00Z",endDate:end},
        {startDate:"2026-12-01",endDate:end},{startDate:"2026-12-01T24:00:00Z",endDate:end},
        {granularity:"hour"},{granularity:"day"},{granularity:"week"},
        {granularity:"day",startDate:"2020-01-01T00:00:00Z",endDate:end}
    ])assert.throws(()=>parseAnalyticsFilters(query,user),AnalyticsInputError);
});
test("all facets use accepted valid rows and integer-to-decimal money, trend has same scope and IST week",()=>{
    const {match}=parseAnalyticsFilters({walletId:wallet,startDate:start,endDate:end},user);
    const pipeline=buildAnalyticsPipeline(match,"week");
    assert.deepEqual(pipeline[0],{$match:match});
    assert.equal(pipeline[1].$set._analysisLong.$convert.to,"long");
    assert.equal(pipeline[2].$set._analysisAmount.$toDecimal,"$_analysisLong");
    assert.ok(JSON.stringify(pipeline[2]).includes("9007199254740991"));
    const facets=pipeline.at(-1).$facet;
    for(const name of ["summary","trend","categories","accounts"])assert.deepEqual(facets[name][0].$match,{_analyticsValid:true,_analyticsStatus:"ACCEPTED"});
    const trunc=facets.trend[2].$group._id.$dateToString.date.$dateTrunc;
    assert.equal(trunc.timezone,"Asia/Kolkata");assert.equal(trunc.startOfWeek,"monday");
    assert.equal(facets.trend.at(-1).$limit,401);
    assert.equal(facets.categories[1].$match.type,"expense");
    assert.equal(facets.categories.at(-1).$limit,12);
});
test("exact total paise beyond JS safe range, refunds, unknown movements, and top category remainder",()=>{
    const filters=parseAnalyticsFilters({},user).filters;
    const data=normalizeAnalytics({
        summary:[{incomePaise:dec("9007199254740993"),expensePaise:dec("9007199254740999"),refundPaise:dec("2"),unclassifiedDebitPaise:dec("400"),unclassifiedCreditPaise:dec("700"),unclassifiedCount:2,acceptedCount:10,transferLegCount:2,adjustmentCount:1}],
        quality:[{pendingCount:1,duplicateCount:3,invalidCount:2}],
        trend:[{_id:"2026-01-01",incomePaise:dec("9007199254740993"),expensePaise:dec("9007199254740999"),refundPaise:dec("2")}],
        categories:[{_id:"Food",amountPaise:dec("9007199254740990"),count:1}],
        accounts:[{_id:wallet,amountPaise:dec("9007199254740999"),count:1}]
    },filters);
    assert.equal(data.summary.classifiedNetPaise,"-4");
    assert.equal(data.summary.netExpensePaise,"9007199254740997");
    assert.equal(data.summary.unclassifiedDebitPaise,"400");
    assert.equal(data.summary.pendingCount,1);
    assert.equal(data.summary.duplicateCount,3);
    assert.equal(data.summary.invalidCount,2);
    assert.equal(data.categoryOtherPaise,"9");
    assert.equal(data.accountOtherPaise,"0");
});
test("empty results are zero, negative net is signed, malformed DB result rejected",()=>{
    const empty=normalizeAnalytics({},parseAnalyticsFilters({},user).filters);
    assert.equal(empty.summary.incomePaise,"0");assert.equal(empty.summary.classifiedNetPaise,"0");assert.deepEqual(empty.trend,[]);
    const refund=normalizeAnalytics({summary:[{expensePaise:10,refundPaise:100}]},{});
    assert.equal(refund.summary.netExpensePaise,"-90");
    assert.throws(()=>normalizeAnalytics({summary:[{incomePaise:1.1}]},{}),/Invalid analytics amount/);
    assert.throws(()=>normalizeAnalytics({summary:[{expensePaise:1}],categories:[{_id:"Food",amountPaise:2,count:1}]},{}),/Inconsistent/);
    assert.throws(()=>normalizeAnalytics({trend:new Array(401).fill({})},{}),AnalyticsInputError);
});
test("HTTP analytics handler scopes reads, sends no-store, rejects invalid queries and hides DB errors",async()=>{
    let called=0,fail=false;
    const app=express();
    app.use((req,res,next)=>{if(req.headers.authorization)req.user={_id:user};next();});
    app.get("/",createAnalyticsController({
        model:{aggregate(pipeline){called++;assert.equal(String(pipeline[0].$match.userId),user);return {option(opts){assert.equal(opts.maxTimeMS,10000);if(fail)throw new Error("private DB details");return Promise.resolve([{}]);}};}},
        log:{error(){}}
    }));
    const server=app.listen(0,"127.0.0.1");await once(server,"listening");
    const url="http://127.0.0.1:"+server.address().port;
    try{
        assert.equal((await fetch(url)).status,401);
        const config={headers:{authorization:"synthetic"}};
        assert.equal((await fetch(url+"?walletId=bad",config)).status,400);
        assert.equal(called,0);
        const response=await fetch(url,config);
        assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"no-store");
        assert.equal((await response.json()).data.summary.expensePaise,"0");
        fail=true;
        const failed=await fetch(url,config);
        assert.equal(failed.status,500);assert.doesNotMatch(JSON.stringify(await failed.json()),/private DB details/);
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test("recorded movements include unidentified debits and credits, while net confirmed remains distinct",()=>{
    const data=normalizeAnalytics({
        summary:[{incomePaise:10000,expensePaise:3000,refundPaise:500,unclassifiedDebitPaise:7000,unclassifiedCreditPaise:1000,unresolvedCount:2}],
        trend:[{_id:"2026-12-01",incomePaise:10000,expensePaise:3000,refundPaise:500,movementDebitPaise:10000,movementCreditPaise:11500}],
        debitCategories:[{_id:"UPI · unspecified",amountPaise:7000,count:1},{_id:"Food",amountPaise:3000,count:1}],
        debitAccounts:[{_id:wallet,amountPaise:10000,count:2}]
    },{granularity:"month"});
    assert.equal(data.summary.movementCreditPaise,"11500");assert.equal(data.summary.movementDebitPaise,"10000");
    assert.equal(data.summary.movementNetPaise,"1500");assert.equal(data.summary.classifiedNetPaise,"7500");
    assert.equal(data.trend[0].movementDebitPaise,"10000");assert.equal(data.debitCategoryOtherPaise,"0");
    assert.equal(data.summary.unresolvedCount,2);
    const pipeline=buildAnalyticsPipeline({},"month").at(-1).$facet;
    assert.ok(JSON.stringify(pipeline.debitCategories).includes("UPI"));
    assert.ok(JSON.stringify(pipeline.trend).includes("unclassified"));
});
