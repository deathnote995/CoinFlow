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
