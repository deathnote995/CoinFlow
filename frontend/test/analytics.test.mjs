import test from "node:test";
import assert from "node:assert/strict";
import {analyticsBounds,analyticsFilters,completeTrend,formatExactPaise,percentOf,periodLabel,validateAnalyticsResponse} from "../src/utils/analytics.js";
import {groupLedgerByPeriod} from "../src/utils/ledger.js";
import {SUPPORTED_PDF_TEMPLATES} from "../src/utils/statementSupport.js";

const now=Date.parse("2026-12-31T18:30:00.000Z"); // January 1 in India
test("IST presets use exact calendar boundaries across year/month transitions",()=>{
    assert.deepEqual(analyticsBounds({preset:"this-month"},now),{start:"2027-01-01",end:"2027-01-01"});
    assert.deepEqual(analyticsBounds({preset:"last-month"},now),{start:"2026-12-01",end:"2026-12-31"});
    assert.deepEqual(analyticsBounds({preset:"last-30"},now),{start:"2026-12-03",end:"2027-01-01"});
    assert.deepEqual(analyticsBounds({preset:"this-week"},now),{start:"2026-12-28",end:"2027-01-01"});
    assert.deepEqual(analyticsFilters({preset:"this-month"},"wallet","auto",now),{startDate:"2026-12-31T18:30:00.000Z",endDate:"2027-01-01T18:30:00.000Z",walletId:"wallet",granularity:"day"});
    assert.deepEqual(analyticsFilters({preset:"all"},"","day",now),{granularity:"year"});
    assert.deepEqual(analyticsFilters({preset:"all"},"","month",now),{granularity:"month"});
});
test("custom ranges validate leap days and chronology, auto interval scales",()=>{
    for(const invalid of [{startDate:"",endDate:"2027-02-01"},{startDate:"2027-02-29",endDate:"2027-03-01"},{startDate:"2027-03-01",endDate:"2027-02-01"}])assert.throws(()=>analyticsBounds({preset:"custom",...invalid}));
    const leap={preset:"custom",startDate:"2024-02-29",endDate:"2024-03-01"};
    assert.equal(analyticsFilters(leap).endDate,"2024-03-01T18:30:00.000Z");
    assert.equal(analyticsFilters({preset:"last-90"},"","auto",now).granularity,"week");
    assert.equal(analyticsFilters({preset:"this-year"},"","auto",now).granularity,"day");
});
test("exact large paise format avoids floating-point truncation and supports negative values",()=>{
    assert.equal(formatExactPaise("9007199254740993"),"₹9,00,71,99,25,47,409.93");
    assert.equal(formatExactPaise("-5"),"−₹0.05");
    assert.equal(formatExactPaise("0"),"₹0.00");
    assert.equal(formatExactPaise(1),"Unavailable");
    assert.equal(percentOf("1","3"),33.3);
    assert.equal(percentOf("0","0"),0);
});
const row=(period,value="0")=>({period,incomePaise:value,expensePaise:"0",refundPaise:"0"});
test("trend zero-fill preserves time spacing: daily, weekly, month, and all-time yearly",()=>{
    const daily=completeTrend([row("2026-12-02","100")],{start:"2026-12-01",end:"2026-12-03"},"day");
    assert.deepEqual(daily.rows,[row("2026-12-01"),row("2026-12-02","100"),row("2026-12-03")]);
    const weekly=completeTrend([], {start:"2026-12-02",end:"2026-12-09"},"week");
    assert.deepEqual(weekly.rows.map(r=>r.period),["2026-11-30","2026-12-07"]);
    const monthly=completeTrend([], {start:"2026-12-20",end:"2027-01-02"},"month");
    assert.deepEqual(monthly.rows.map(r=>r.period),["2026-12-01","2027-01-01"]);
    const yearly=completeTrend([row("2024-01-01","10"),row("2026-01-01","20")],{start:"",end:""},"year");
    assert.deepEqual(yearly.rows.map(r=>r.period),["2024-01-01","2025-01-01","2026-01-01"]);
    assert.equal(completeTrend([row("2000-01-01"),row("2026-01-01")],{start:"",end:""},"day").sparse,true);
    assert.match(periodLabel("2026-12-01","month"),/Dec/);
});
test("ledger groups by IST month and year, preserving ordering and transfer pairs",()=>{
    const rows=[
        {_id:"new",date:"2026-12-31T18:30:00Z"},
        {_id:"dec",date:"2026-12-31T18:29:59Z"},
        {_id:"1",date:"2026-11-30T18:30:00Z",type:"transfer",direction:"DEBIT",walletId:"A",relatedWalletId:"B",amountPaise:10,transferGroupId:"g"},
        {_id:"2",date:"2026-11-30T18:30:00Z",type:"transfer",direction:"CREDIT",walletId:"B",relatedWalletId:"A",amountPaise:10,transferGroupId:"g"},
        {_id:"nov",date:"2026-11-30T18:29:59Z"},{_id:"bad",date:null}
    ];
    const month=groupLedgerByPeriod(rows);
    assert.deepEqual(month.map(g=>g.key),["2027-01","2026-12","2026-11","unknown"]);
    assert.equal(month[0].label,"January 2027");assert.equal(month[1].entries.length,2);
    assert.ok(month[1].entries[1].paired);
    assert.deepEqual(groupLedgerByPeriod(rows,"year").map(g=>g.key),["2027","2026","unknown"]);
    assert.equal(groupLedgerByPeriod([rows[2]])[0].entries[0].paired,null);
    assert.deepEqual(groupLedgerByPeriod([]),[]);
});
const response={success:true,data:{
    filters:{granularity:"day"},timezone:"Asia/Kolkata",
    summary:{movementDebitPaise:"250",movementCreditPaise:"100",movementNetPaise:"-150",unresolvedCount:0,incomePaise:"100",expensePaise:"250",refundPaise:"0",netExpensePaise:"250",classifiedNetPaise:"-150",unclassifiedDebitPaise:"0",unclassifiedCreditPaise:"0",acceptedCount:2,unclassifiedCount:0,transferLegCount:0,adjustmentCount:0,pendingCount:0,duplicateCount:0,invalidCount:0},
    trend:[{...row("2026-12-01","100"),movementDebitPaise:"250",movementCreditPaise:"100"}],debitCategories:[{id:"Food",amountPaise:"250",count:1}],debitAccounts:[{id:"account",amountPaise:"250",count:1}],debitCategoryOtherPaise:"0",debitAccountOtherPaise:"0",categories:[{id:"Food",amountPaise:"250",count:1}],accounts:[{id:"account",amountPaise:"250",count:1}],categoryOtherPaise:"0",accountOtherPaise:"0"
}};
test("response validation requires safe amount strings, sorted real dates and counts",()=>{
    assert.deepEqual(validateAnalyticsResponse(response),response.data);
    for(const modify of [
        d=>{d.summary.incomePaise=100;},d=>{d.summary.expensePaise="-100";},d=>{d.summary.acceptedCount=-1;},
        d=>{d.trend[0].period="2026-02-30";},d=>{d.trend=[row("2026-12-02"),row("2026-12-01")];},
        d=>{d.categoryOtherPaise="bad";},d=>{d.timezone="UTC";}
    ]){
        const invalid=structuredClone(response);modify(invalid.data);
        assert.throws(()=>validateAnalyticsResponse(invalid),/Invalid analytics response/);
    }
});
test("statement compatibility lists seven recognized, sample-specific PDF templates",()=>{
    assert.equal(SUPPORTED_PDF_TEMPLATES.length,7);
    assert.ok(SUPPORTED_PDF_TEMPLATES.some(t=>t.bank==="HDFC Bank"&&/blocked/.test(t.note)));
    assert.ok(!SUPPORTED_PDF_TEMPLATES.some(t=>/Kotak|Baroda|Canara/.test(t.bank)));
});
test("movement response fields are mandatory and missing periods have zero movement",()=>{
    const invalid=structuredClone(response);delete invalid.data.summary.movementDebitPaise;
    assert.throws(()=>validateAnalyticsResponse(invalid),/Invalid movement analytics response/);
    const {rows}=completeTrend(response.data.trend,{start:"2026-12-01",end:"2026-12-02"},"day");
    assert.equal(rows[1].movementDebitPaise,"0");assert.equal(rows[1].movementCreditPaise,"0");
});
