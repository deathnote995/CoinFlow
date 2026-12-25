import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {groupPdfLines} from "../src/utils/statementPdf.util.js";
import {adaptProfiledBankPdf} from "../src/utils/statementBankProfiles.util.js";
import {previewInWorker} from "../src/services/statementPreviewWorker.service.js";
import {importPlan} from "../src/utils/statementImportPlan.util.js";

const secret="a".repeat(64);
const fake="123456789012";
const fixtures=[
    {bank:"PNB",meta:"Statement of Account:"+fake, brand:"***Generated through PNB ONE***",labels:["Date","Instrument ID","Amount(INR)","Type","Balance","Remarks"],x:[56.8,100.7,165.4,231,283.6,433.2],r:[["02-01-2025","002","20.00","DR","1080.00","Synthetic debit"],["01-01-2025","001","100.00","CR","1100.00","Synthetic credit"]],balance:4,reverse:true},
    {bank:"AXIS",meta:"Statement of Axis Account No :"+fake,labels:["Tran Date","Chq No","Particulars","Debit","Credit","Balance","Init."],x:[39.7,91.7,202.8,339.3,400.1,473.1,537.8],r:[["01-01-2025","001","Synthetic credit","","100","1100","001"],["02-01-2025","002","Synthetic debit","20","","1080","001"]],balance:5},
    {bank:"HDFC",meta:"Account No : "+fake,brand:"HDFC BANK LIMITED",labels:["Date","Narration","Chq./Ref.No.","Value Dt","Withdrawal Amt.","Deposit Amt.","Closing Balance"],x:[39.9,152.7,292,361.5,405.3,491.1,564.3],r:[["01/01/2025","Synthetic credit","001","01/01/2025","","100","1100"],["02/01/2025","Synthetic debit","002","02/01/2025","20","","1080"]],balance:6},
    {bank:"ICICI",meta:"Statement of Transactions in Savings Account Number: "+fake,brand:"www.icicibank.com",labels:["DATE","MODE**","PARTICULARS","DEPOSITS","WITHDRAWALS","BALANCE"],x:[27,75.7,158.5,387.5,443.9,545.5],r:[["01/01/2025","UPI","Synthetic credit","100","","1100"],["02/01/2025","UPI","Synthetic debit","","20","1080"]],balance:5},
    {bank:"UCO",meta:"Statement for A/c "+fake,brand:"UCO Bank",labels:["Date","Particulars","Instrument No","Withdrawals","Deposits","Balance"],x:[22.3,85.2,236.7,338.3,443,535.4],r:[["02-01-2025","Synthetic debit","002","20","","1080"],["01-01-2025","Synthetic credit","001","","100","1100"]],balance:5,reverse:true},
    {bank:"UNION",meta:"Account Number : "+fake,brand:"Union Bank of India",labels:["Tran Id","Tran Date","Remarks","Amount (Rs.)","Balance (Rs.)"],x:[46.9,130.3,270.3,393.3,484.9],r:[["002","02-01-2025","Synthetic debit","20.00 (Dr)","1080"],["001","01-01-2025","Synthetic credit","100.00 (Cr)","1100"]],balance:4,reverse:true}
];
const item=(text,x,y,width=Math.min(28,text.length*2.5))=>({text,x,y,width,rotated:false,direction:"ltr",height:9});
function layout(f,{badBalance=false,badSummary=false}={}){
    const brand=f.bank==="PNB"||f.bank==="HDFC"?[]:f.brand?[item(f.brand,35,740)]:[];
    const items=[item(f.meta,35,760),...brand,...f.labels.map((label,i)=>item(label,f.x[i],700))];
    const rows=f.r.map(r=>[...r]);
    if(badBalance)rows[1][f.balance]="999";
    rows.forEach((r,i)=>r.forEach((v,j)=>{if(v)items.push(item(v,f.x[j],660-i*25));}));
    if(f.bank==="HDFC"){
        items.push(item("STATEMENT SUMMARY :-",35,400));
        ["Opening Balance","Dr Count","Cr Count","Debits","Credits","Closing Bal"].forEach((v,i)=>items.push(item(v,35+i*85,385)));
        ["1000","1","1","20",badSummary?"0":"100","1080"].forEach((v,i)=>items.push(item(v,35+i*85,365)));
        items.push(item(f.brand,35,50));
    }
    if(f.bank==="PNB")items.push(item(f.brand,35,400));
    return {pageCount:1,pages:[{number:1,rotation:0,lines:groupPdfLines(items)}]};
}
for(const f of fixtures)test(f.bank+" verified geometry and exact signed balances",()=>{
    const data=adaptProfiledBankPdf(layout(f),{includeImportData:true});
    assert.equal(data.bankHint,f.bank);
    assert.equal(data.validRowCount,2);
    assert.equal(data.accountLast4,"9012");
    assert.equal(data.debitTotalPaise,"2000");
    assert.equal(data.creditTotalPaise,"10000");
    assert.ok(!data.importBlockedReason);
    const plan=importPlan({...data,status:"PREVIEW_READY"},{secret});
    assert.equal(plan.closingBalance.amountPaise,108000);
    assert.equal(plan.rows.length,2);
    assert.notEqual(plan.evidence.stableAccountId,fake);
    assert.throws(()=>adaptProfiledBankPdf(layout(f,{badBalance:true})),/reconcile/);
    assert.equal(adaptProfiledBankPdf(layout(f)).stableAccountId,undefined);
});
test("HDFC summary mismatch yields rows but no import plan",()=>{
    const data=adaptProfiledBankPdf(layout(fixtures[2],{badSummary:true}),{includeImportData:true});
    assert.equal(data.validRowCount,2);
    assert.ok(data.importBlockedReason);
    assert.equal(importPlan({...data,status:"PREVIEW_READY"},{secret}),null);
});
const folder=process.env.COINFLOW_BANK_FIXTURE_DIR;
for(const [bank,prefix,expected,blocked] of [
    ["PNB","PNBONE",61,false],["AXIS","axis-bank",72,false],["HDFC","hdfc-bank",85,true],
    ["ICICI","icici-bank",705,false],["UCO","uco-bank",63,false],["UNION","union-bank",137,false]
]) test("real "+bank+" PDF worker regression (private local fixtures)",{skip:!folder},async()=>{
    const filename=(await readdir(folder)).find(f=>f.startsWith(prefix)&&f.endsWith(".pdf")&&(bank!=="PNB"||f.endsWith("_unlocked.pdf")));
    assert.ok(filename,"Required local fixture is missing.");
    const bytes=await readFile(join(folder,filename));
    const data=await previewInWorker(Buffer.concat([Buffer.alloc(2),bytes]),"pdf",undefined,true);
    assert.equal(data.status,"PREVIEW_READY");assert.equal(data.bankHint,bank);
    assert.equal(data.validRowCount,expected);assert.equal(data.invalidRowCount,0);
    assert.ok(data.stableAccountId);assert.equal(Boolean(data.importBlockedReason),blocked);
    const plan=importPlan(data,{secret});
    if(blocked)assert.equal(plan,null);
    else {assert.equal(plan.rows.length,expected);assert.ok(plan.closingBalance);}
});
