// Optional live MongoDB aggregation test; explicitly set COINFLOW_TEST_MONGO_URI.
// Creates only a uniquely named ephemeral database, then drops that database.
// Run against a disposable/test MongoDB deployment, never a production URI.
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {randomUUID} from "node:crypto";
import {buildAnalyticsPipeline,normalizeAnalytics,parseAnalyticsFilters} from "../src/utils/analytics.util.js";

if(!process.env.COINFLOW_TEST_MONGO_URI)throw new Error("Set COINFLOW_TEST_MONGO_URI to a disposable MongoDB test deployment.");
const dbName="coinflow_analytics_test_"+randomUUID().replaceAll("-","");
const conn=await mongoose.createConnection(process.env.COINFLOW_TEST_MONGO_URI,{dbName}).asPromise();
try{
    const tx=conn.collection("transactions");
    const userId=new mongoose.Types.ObjectId(),other=new mongoose.Types.ObjectId();
    const walletId=new mongoose.Types.ObjectId(),second=new mongoose.Types.ObjectId();
    const base={userId,walletId,currency:"INR",date:new Date("2026-12-01T00:00:00+05:30"),reviewStatus:"ACCEPTED",type:"expense",direction:"DEBIT",amountPaise:1000,category:"Food"};
    await tx.insertMany([
        base,{...base,amountPaise:2000,date:new Date("2026-12-31T23:59:59+05:30"),category:"Travel"},
        {...base,type:"income",direction:"CREDIT",amountPaise:10000},
        {...base,type:"refund",direction:"CREDIT",amountPaise:500},
        {...base,type:"unclassified",category:"General",paymentChannel:"UPI",amountPaise:1000},
        {...base,type:"transfer",amountPaise:3000},{...base,type:"transfer",direction:"CREDIT",walletId:second,amountPaise:3000},
        {...base,type:"adjustment",amountPaise:200},
        {...base,reviewStatus:"NEEDS_REVIEW",amountPaise:99999},{...base,reviewStatus:"DUPLICATE",amountPaise:88888},
        {...base,amountPaise:1.5},{...base,amountPaise:100,currency:"USD"},{...base,type:"income",direction:"DEBIT"},
        {...base,userId:other,amountPaise:100000000},
        {...base,date:new Date("2027-01-01T00:00:00+05:30"),amountPaise:100000000},
        {...base,date:new Date("2026-11-30T23:59:59+05:30"),amountPaise:100000000},
        {...base,amountPaise:9007199254740991,category:"Large",date:new Date("2027-01-01T00:00:00+05:30")},
        {...base,amountPaise:2,category:"Large",date:new Date("2027-01-01T00:00:00+05:30")}
    ]);
    async function get(query){
        const {match,filters}=parseAnalyticsFilters(query,userId);
        const [facet]=await tx.aggregate(buildAnalyticsPipeline(match,filters.granularity)).toArray();
        return normalizeAnalytics(facet,filters);
    }
    const data=await get({month:"2026-12",granularity:"month"});
    assert.equal(data.summary.incomePaise,"10000");assert.equal(data.summary.expensePaise,"3000");assert.equal(data.summary.refundPaise,"500");
    assert.equal(data.summary.classifiedNetPaise,"7500");assert.equal(data.summary.unclassifiedDebitPaise,"1000");
    assert.equal(data.summary.movementDebitPaise,"4000");assert.equal(data.summary.movementCreditPaise,"10500");assert.equal(data.summary.movementNetPaise,"6500");
    assert.equal(data.summary.unresolvedCount,1);assert.equal(data.debitCategories.find(r=>r.id==="UPI · unspecified").amountPaise,"1000");
    assert.equal(data.trend[0].movementDebitPaise,"4000");
    assert.equal(data.summary.transferLegCount,2);assert.equal(data.summary.pendingCount,1);assert.equal(data.summary.duplicateCount,1);assert.equal(data.summary.invalidCount,3);
    assert.equal(data.trend[0].period,"2026-12-01");assert.equal(data.trend.length,1);
    const perWallet=await get({month:"2026-12",walletId:String(second)});
    assert.equal(perWallet.summary.transferLegCount,1);assert.equal(perWallet.summary.expensePaise,"0");
    const january=await get({month:"2027-01"});
    assert.equal(january.summary.expensePaise,(9007199254740991n+100000000n+2n).toString());
    console.log("Analytics integration passed: exact decimal sums, review exclusions, account/owner scoping, IST boundaries.");
}finally{
    await conn.dropDatabase();
    await conn.close();
}
