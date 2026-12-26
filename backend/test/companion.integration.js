// Run only against a development MongoDB replica set (Atlas development DB).
// Uses synthetic isolated user and deletes only that user's documents.
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {randomUUID} from "node:crypto";
import User from "../src/models/User.model.js";
import Wallet from "../src/models/Wallet.model.js";
import Transaction from "../src/models/Transaction.model.js";
import CompanionDevice from "../src/models/CompanionDevice.model.js";
import CompanionAccount from "../src/models/CompanionAccount.model.js";
import SmsReceipt from "../src/models/SmsReceipt.model.js";
import StatementImport from "../src/models/StatementImport.model.js";
import AccountSourceIdentity from "../src/models/AccountSourceIdentity.model.js";
import ClassificationRule from "../src/models/TransactionClassificationRule.model.js";
import {createPairing,claimPairing,lookupDevice,listCompanion,resolveSmsAccount,ingestSms,revokeDevice} from "../src/services/companion.service.js";
import {ingestStatementBatch} from "../src/services/statementIngestion.service.js";
import {dateOnlyStart} from "../src/utils/statementIngestion.util.js";

if(!process.env.MONGO_URI||process.env.NODE_ENV==="production"||!/^[0-9a-f]{64}$/i.test(process.env.ACCOUNT_IDENTITY_SECRET??""))
    throw Error("Development MONGO_URI and ACCOUNT_IDENTITY_SECRET required. Never run against production.");
let userId;
try{
    await mongoose.connect(process.env.MONGO_URI);
    await Promise.all([Wallet,User,Transaction,CompanionDevice,CompanionAccount,SmsReceipt,StatementImport,AccountSourceIdentity,ClassificationRule].map(m=>m.init()));
    const user=new User({name:"Companion smoke test",email:"companion-"+randomUUID()+"@example.invalid",password:"Aa1!"+randomUUID(),isEmailVerified:true,balanceAlertThreshold:500});
    userId=user._id;await user.save();
    const day=new Date(Date.now()+330*60000-86400000).toISOString().slice(0,10);
    const start=dateOnlyStart(day);
    const wallet=await Wallet.create({userId,accName:"Synthetic bank",accType:"Savings",institutionCode:"SBI",accountLast4:"1234",
        openingBalancePaise:60000,openingBalanceAsOf:new Date(start.getTime()-1),curBalancePaise:60000,balanceStatus:"MANUAL",balanceAsOf:new Date(start.getTime()-1)});
    const invite=await createPairing(userId,"Synthetic Android");
    const paired=await claimPairing(invite.code);
    await assert.rejects(()=>claimPairing(invite.code),e=>e.status===401);
    const auth=await lookupDevice(paired.token);
    console.log("PASS: one-time pairing and bearer auth");
    const event={bank:"SBI",last4:"1234",direction:"DEBIT",amountPaise:20000,date:day,datePrecision:"DATE",referenceId:"123456789012",counterparty:"Delhi Metro Rail"};
    assert.equal((await ingestSms(auth,event)).status,"NEEDS_ACCOUNT");
    assert.equal(await Transaction.countDocuments({userId}),0);
    const account=(await listCompanion(user)).accounts[0];
    assert.equal(account.candidates[0].id,String(wallet._id));
    await resolveSmsAccount(userId,account.id,{action:"LINK",walletId:String(wallet._id)});
    console.log("PASS: pending discovery requires explicit wallet confirmation");
    const results=await Promise.all([ingestSms(auth,event),ingestSms(auth,event)]);
    assert.ok(results.every(r=>r.status==="ACCEPTED"&&r.alert?.kind==="LOW_LEDGER"));
    assert.equal(results.filter(r=>r.replay).length,1);
    assert.equal(await Transaction.countDocuments({userId}),1);
    assert.equal((await Wallet.findById(wallet._id)).curBalancePaise,40000);
    console.log("PASS: concurrent retry records once, updates balance, stable low-balance alert");
    const later={...event,amountPaise:1000,referenceId:"123456789013"};
    assert.equal((await ingestSms(auth,later)).alert,null);
    assert.equal((await Wallet.findById(wallet._id)).curBalancePaise,39000);
    console.log("PASS: no repeated alert while balance remains low");
    const statement=await ingestStatementBatch({userId,batchId:randomUUID(),selectedWalletId:String(wallet._id),
        evidence:{institutionCode:"SBI",accountLast4:"1234"},rows:[{sourceRecordId:"synthetic-statement-row",amountPaise:20000,
        direction:"DEBIT",description:"UPI/DR/123456789012/DELHI METRO RAIL",referenceId:event.referenceId,date:day,datePrecision:"DATE"}]});
    assert.equal(statement.summary.duplicates,1);
    assert.equal(await Transaction.countDocuments({userId}),2);
    assert.equal((await Wallet.findById(wallet._id)).curBalancePaise,39000);
    console.log("PASS: later matching statement does not double count SMS");
    const pnb={bank:"PNB",last4:"5678",direction:"CREDIT",amountPaise:205600,date:new Date(start.getTime()+3600000).toISOString(),
        datePrecision:"DATETIME",referenceId:"987654321012",counterparty:"Sample Person",availableBalancePaise:1339977};
    assert.equal((await ingestSms(auth,pnb)).status,"NEEDS_ACCOUNT");
    const pnbAccount=(await listCompanion(user)).accounts.find(a=>a.bank==="PNB");
    const pnbWallet=await resolveSmsAccount(userId,pnbAccount.id,{action:"CREATE"});
    assert.equal((await ingestSms(auth,pnb)).status,"ACCEPTED");
    const actual=await Wallet.findById(pnbWallet.walletId);
    assert.equal(actual.curBalancePaise,null);assert.equal(actual.availableBalancePaise,1339977);
    console.log("PASS: PNB available balance displayed separately without inventing ledger balance");
    await revokeDevice(userId,paired.deviceId);
    await assert.rejects(()=>lookupDevice(paired.token),e=>e.status===401);
    await assert.rejects(()=>ingestSms(auth,event),e=>e.status===401);
    const second=await claimPairing((await createPairing(userId,"Second fixture")).code);
    await User.updateOne({_id:userId},{$inc:{sessionVersion:1}});
    await assert.rejects(()=>lookupDevice(second.token),e=>e.status===401);
    console.log("PASS: revocation and password-session invalidation");
    console.log("ALL COMPANION DB SMOKE TESTS PASSED");
}finally{
    if(userId&&mongoose.connection.readyState===1){
        for(const model of [SmsReceipt,CompanionAccount,CompanionDevice,StatementImport,AccountSourceIdentity,ClassificationRule,Transaction,Wallet])await model.deleteMany({userId});
        await User.deleteOne({_id:userId});
    }
    await mongoose.disconnect();
}
