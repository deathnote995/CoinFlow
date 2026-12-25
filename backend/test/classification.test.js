import test from "node:test";
import assert from "node:assert/strict";
import {classifyTransaction} from "../src/services/categorisation.service.js";
import {validateClassification,withMerchantRule} from "../src/utils/classification.util.js";
test("bank names and payment rails alone never become expense or income",()=>{
    for(const text of ["UPI/DR/SYNTHETIC PERSON/PNB","NEFT-CREDIT","UPI/CR/PhonePe","PAYTM/TRANSFER","AUTO TRANSFER"]){
        for(const direction of ["CREDIT","DEBIT"])assert.equal(classifyTransaction(text,direction).type,"unclassified");
    }
});
test("recognizes explicit merchant and earnings safely; cash and investments are movements",()=>{
    assert.deepEqual(classifyTransaction("UPI/DR/SWIGGY","DEBIT"),{merchant:"Swiggy",category:"Food",type:"expense"});
    assert.equal(classifyTransaction("SALARY CREDIT","CREDIT").type,"income");
    assert.equal(classifyTransaction("UPI/CR/SWIGGY REFUND","CREDIT").type,"refund");
    assert.equal(classifyTransaction("CAN ROBMFSIP-BillPay","DEBIT").category,"Investment");
    assert.equal(classifyTransaction("CAN ROBMFSIP-BillPay","DEBIT").type,"unclassified");
    assert.equal(classifyTransaction("ATM Cash Withdrawal","DEBIT").type,"unclassified");
    assert.equal(classifyTransaction("SIP CREDIT","CREDIT").type,"unclassified");
});
test("user preference applies to known merchant and matching direction only",()=>{
    const rules=[{merchant:"Swiggy",direction:"DEBIT",type:"expense",category:"Meals"}];
    assert.equal(withMerchantRule("UPI/DR/SWIGGY","DEBIT",rules).category,"Meals");
    assert.equal(withMerchantRule("UPI/CR/SWIGGY REFUND","CREDIT",rules).type,"refund");
    assert.equal(withMerchantRule("UPI/DR/PERSON","DEBIT",rules).category,"General");
});
test("classification validation rejects unpaired transfer, invalid direction and category",()=>{
    for(const input of [{type:"transfer",category:"Transfer"},{type:"income",category:"Salary"},{type:"expense",category:""},{type:"expense",category:"a\nb"}])assert.equal(validateClassification(input,"DEBIT"),null);
    assert.deepEqual(validateClassification({type:"expense",category:"  Meals "},"DEBIT"),{type:"expense",category:"Meals"});
});

import {CLASSIFIER_VERSION,detectPaymentChannel,needsPurposeReview} from "../src/services/categorisation.service.js";
import {legacyClassificationFilter} from "../src/controllers/transactionClassification.controller.js";
import {classifyWithLocalAi,localAiEnabled,merchantCue,validateAiResult} from "../src/services/localClassification.service.js";
test("expanded rules recognize Indian statement merchants, earnings, and non-spending movements",()=>{
    for(const [text,dir,category,type] of [
        ["UPI/DR/123456789012/BIGBASKET/ICIC","DEBIT","Groceries","expense"],
        ["UPI-DR-123456789012-KFC","DEBIT","Food","expense"],
        ["UPI/DR/123456789012/PHARMEASY","DEBIT","Healthcare","expense"],
        ["POS PURCHASE RANDOM STORE","DEBIT","Other purchases","expense"],
        ["SBINT CREDIT","CREDIT","Investment income","income"],
        ["CREDIT CARD BILL PAYMENT","DEBIT","Credit card payment","unclassified"],
        ["NEFT-LOAN DISBURSEMENT","CREDIT","Loan payment","unclassified"],
        ["CDM DEPOSIT","CREDIT","Cash deposit","unclassified"],
        ["POS ATM CASH WITHDRAWAL","DEBIT","Cash withdrawal","unclassified"],
        ["UPI/CR/000000000000/FOOD PERSON","CREDIT","General","unclassified"]
    ]){const c=classifyTransaction(text,dir);assert.equal(c.category,category,text);assert.equal(c.type,type,text);}
    assert.equal(detectPaymentChannel("UPI/DR/123456789012/PERSON"),"UPI");
    assert.equal(detectPaymentChannel("NEFT-123456789012"),"BANK_TRANSFER");
    assert.equal(detectPaymentChannel("NACH-DR-CREDIT CARD PAYMENT"),"AUTO_DEBIT");
    const unknown=withMerchantRule("UPI/CR/123456789012/PERSON","CREDIT");
    assert.equal(unknown.type,"unclassified");assert.equal(unknown.paymentChannel,"UPI");assert.equal(unknown.classificationVersion,CLASSIFIER_VERSION);
    assert.equal(needsPurposeReview(unknown),true);assert.equal(needsPurposeReview({...unknown,category:"Investment"}),false);
});
test("legacy upgrade includes automatic old records but protects user and rules, owner, transfer and review status",()=>{
    const filter=legacyClassificationFilter("owner");
    assert.equal(filter.userId,"owner");
    assert.ok(filter.classificationOrigin.$nin.includes("USER"));
    assert.ok(filter.classificationOrigin.$nin.includes("RULE"));
    assert.equal(filter.classificationVersion.$ne,CLASSIFIER_VERSION);
    assert.equal(filter.reviewStatus,"ACCEPTED");
    assert.ok(filter.type.$nin.includes("transfer"));
});
test("local AI defaults off, removes identifiers, rejects unsupported categories and forged evidence",async()=>{
    assert.equal(localAiEnabled({}),false);assert.equal(localAiEnabled({COINFLOW_LOCAL_AI_MODEL:"abc-cloud"}),false);
    const cue=merchantCue("UPI/DR/123456789012/ACME BAKERS/abcd@bank/ABCD0123456");
    assert.doesNotMatch(cue,/123456|@|ABCD0/);
    assert.match(cue,/ACME BAKERS/);
    assert.deepEqual(validateAiResult({items:[{id:0,category:"Food",evidence:"ACME BAKERS"}]},[cue]),["Food"]);
    assert.deepEqual(validateAiResult({items:[{id:0,category:"Food",evidence:"imagined"}]},[cue]),[null]);
    assert.deepEqual(validateAiResult({items:[{id:0,category:"income",evidence:"ACME"}]},[cue]),[null]);
    assert.equal(validateAiResult({items:[{id:1,category:"Food",evidence:"ACME"}]},[cue]),null);
    const result=await classifyWithLocalAi([{description:"UPI/DR/123456789012/ACME BAKERS",amountPaise:123456789,date:"private",walletId:"private"}],{
        env:{COINFLOW_LOCAL_AI_MODEL:"local-model"},fetcher:async(url,opts)=>{
            assert.equal(url,"http://127.0.0.1:11434/api/chat");assert.equal(opts.redirect,"error");
            assert.doesNotMatch(opts.body,/123456789|private/);
            return {ok:true,text:async()=>JSON.stringify({message:{content:JSON.stringify({items:[{id:0,category:"Food",evidence:"ACME BAKERS"}]})}})};
        }
    });
    assert.deepEqual(result,["Food"]);
});
