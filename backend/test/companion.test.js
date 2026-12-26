import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {normalizeSmsEvent,strongSmsMatch,smsTimestampReview,applyAvailableSnapshot,balanceObservation,nextSmsAlert} from "../src/utils/smsIngestion.util.js";
import {calculateBalanceFromAnchor} from "../src/services/balance.service.js";
import {withMerchantRule} from "../src/utils/classification.util.js";
import {mobileRouter} from "../src/routes/companion.route.js";
const now=Date.parse("2026-12-25T10:00:00.000Z");
const sbi={bank:"SBI",last4:"1234",direction:"DEBIT",amountPaise:20000,date:"2026-12-24",datePrecision:"DATE",referenceId:"123456789012",counterparty:"DELHI METRO RAIL"};
const pnb={bank:"PNB",last4:"5678",direction:"CREDIT",amountPaise:205600,date:"2026-12-20T18:28:34.000Z",datePrecision:"DATETIME",referenceId:"234567890123",counterparty:"Sample Person",availableBalancePaise:1339977};
test("normalization: exact date/time, paise and stable scoped identity",()=>{
    const a=normalizeSmsEvent(sbi,now), b=normalizeSmsEvent(pnb,now);
    assert.equal(a.date.toISOString(),"2026-12-23T18:30:00.000Z");
    assert.equal(a.datePrecision,"DATE");assert.equal(b.availableBalancePaise,1339977);assert.equal(b.day,"2026-12-20");
    assert.equal(a.eventKey,normalizeSmsEvent({...sbi,counterparty:"OTHER"},now).eventKey);
    assert.notEqual(a.eventKey,normalizeSmsEvent({...sbi,referenceId:"999999999999"},now).eventKey);
    assert.equal(withMerchantRule(a.description,a.direction).category,"Transport");
});
test("only normalized fields accepted; reject malformed, old and future events",()=>{
    for(const patch of [{rawBody:"private"},{userId:"fake"},{bank:"OTHER"},{last4:"123456"},{counterparty:"secret@upi"},{counterparty:"1234567890"},
        {date:"2026-02-30"},{date:"2026-12-26"},{date:"2024-01-01"},{amountPaise:0},{amountPaise:2.5},{amountPaise:"20"},{direction:"CREDIT"},{referenceId:"123"},{availableBalancePaise:100}]){
        assert.throws(()=>normalizeSmsEvent({...sbi,...patch},now));
    }
    assert.throws(()=>normalizeSmsEvent({...pnb,date:"2026-12-20T23:58:34+05:30"},now));
});
test("statement/SMS exact UPI reference comparison requires accepted same-day amount and direction",()=>{
    const a=normalizeSmsEvent(sbi,now);
    const row={reviewStatus:"ACCEPTED",date:a.date,amountPaise:a.amountPaise,direction:a.direction,description:"UPI/DR/123456789012/Sample"};
    assert.equal(strongSmsMatch(row,a),true);
    for(const patch of [{description:"UPI/DR/123456789013/Sample"},{description:"123456789012"},{direction:"CREDIT"},{amountPaise:1},{date:new Date("2026-12-25T18:30:00Z")},{reviewStatus:"NEEDS_REVIEW"}])
        assert.equal(strongSmsMatch({...row,...patch},a),false);
});
test("date-only SMS safely applied after prior day anchor; overlapping day requires review",()=>{
    const a=normalizeSmsEvent(sbi,now);
    const wallet={openingBalancePaise:40000,openingBalanceAsOf:new Date("2026-12-23T18:29:59.999Z"),accType:"Savings"};
    assert.equal(smsTimestampReview(a,{asOf:wallet.openingBalanceAsOf}),null);
    assert.equal(smsTimestampReview(a,{asOf:new Date("2026-12-24T05:00:00Z")}),"AMBIGUOUS_TIMESTAMP");
    const result=calculateBalanceFromAnchor({wallet,transactions:[{...a,source:"SMS",reviewStatus:"ACCEPTED"}]});
    assert.equal(result.curBalancePaise,20000);assert.equal(result.balanceStatus,"ESTIMATED");
    assert.equal(calculateBalanceFromAnchor({wallet,transactions:[{...a,source:"STATEMENT",reviewStatus:"ACCEPTED"}]}).curBalancePaise,40000);
});
test("PNB available amount is separate from ledger; stale observations never overwrite newer",()=>{
    const event=normalizeSmsEvent(pnb,now),wallet={accType:"Savings",curBalancePaise:null};
    assert.equal(applyAvailableSnapshot(wallet,event),true);
    assert.equal(wallet.curBalancePaise,null);
    assert.equal(balanceObservation(wallet).amount,1339977);
    assert.equal(applyAvailableSnapshot(wallet,{...event,date:new Date(event.date.getTime()-1),availableBalancePaise:1}),false);
    assert.equal(wallet.availableBalancePaise,1339977);
    assert.equal(calculateBalanceFromAnchor({wallet,transactions:[]}).curBalancePaise,null);
});
test("low-balance threshold alerts once, rearms on recovery, ignores older observations",()=>{
    const wallet={isActive:true,balanceAlertsEnabled:true,accType:"Savings"};
    const user={balanceAlertThreshold:500};
    const obs=(amount,asOf)=>({amount,asOf,basis:"LOW_AVAILABLE"});
    assert.equal(nextSmsAlert(wallet,user,obs(40000,1),true),"LOW_AVAILABLE");
    assert.equal(nextSmsAlert(wallet,user,obs(30000,2),true),null);
    assert.equal(nextSmsAlert(wallet,user,obs(90000,1),true),null);
    assert.equal(nextSmsAlert(wallet,user,obs(90000,3),true),null);
    assert.equal(nextSmsAlert(wallet,user,obs(40000,4),true),"LOW_AVAILABLE");
    assert.equal(nextSmsAlert(wallet,user,obs(30000,5),false),null);
});
test("native transport rejects cookie/Origin, malformed bearer and wrong content type before database",async()=>{
    const app=express();app.use(express.json());app.use("/api/mobile",mobileRouter);
    const server=app.listen(0,"127.0.0.1");
    try{
        await new Promise(resolve=>server.once("listening",resolve));
        const base="http://127.0.0.1:"+server.address().port+"/api/mobile";
        const get=headers=>fetch(base+"/status",{headers});
        assert.equal((await get({Cookie:"session=test"})).status,403);
        assert.equal((await get({Origin:"http://localhost:5173"})).status,403);
        assert.equal((await get({Authorization:"Bearer invalid"})).status,401);
        assert.equal((await fetch(base+"/events",{method:"POST",body:"not json"})).status,415);
        assert.equal((await fetch(base+"/pair",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,401);
    }finally{await new Promise(resolve=>server.close(resolve));}
});
