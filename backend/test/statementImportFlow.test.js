import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {readFile} from "node:fs/promises";
import {createStatementStage} from "../src/services/statementStage.service.js";
import {makeStatementPreviewController} from "../src/controllers/statementUpload.controller.js";
import {previewInWorker} from "../src/services/statementPreviewWorker.service.js";
import {makeImportController} from "../src/controllers/statementImport.controller.js";
import {importPlan} from "../src/utils/statementImportPlan.util.js";
import {createStatementPreview} from "../src/services/statementPreview.service.js";
import {groupPdfLines} from "../src/utils/statementPdf.util.js";
import {adaptCenteredSbi} from "../src/utils/statementSbiCentered.util.js";
import {adaptBankPdf} from "../src/utils/statementBankPdf.util.js";

const secret="c".repeat(64);
const fakeAccount="123456789012";
const item=(text,center,y,width=text.length*4)=>({text,x:center-width/2,y,width,height:10,direction:"ltr",rotated:false});
function centered(){
    const items=[
        item("STATE BANK OF INDIA",300,775),item("Account Number : "+fakeAccount,160,645),
        item("Account Description : REGULAR SAVINGS BANK ACCOUNT",180,517),
        item("Ref/Cheque",340,486),item("No.",340,474),
        ...["Txn Date","Value Date","Description","Debit","Credit","Balance"].map((v,i)=>item(v,[50,120,230,405,470,545][i],480)),
        item("01-01-25",50,445),item("01-01-25",120,445),item("Synthetic",230,451),item("credit",230,439),
        item("001",340,445),item("-",405,445),item("100.00 CR",470,445),item("1100.00 CR",545,445),
        item("02-01-25",50,415),item("02-01-25",120,415),item("Synthetic debit",230,415),
        item("002",340,415),item("20.00",405,421),item("DR",405,409),item("-",470,415),item("1080.00 CR",545,415),
        item("Page No. : 1",550,30)
    ];
    return {pageCount:2,pages:[{number:1,rotation:0,lines:groupPdfLines(items)},{number:2,rotation:0,lines:groupPdfLines([
        item("STATE BANK OF INDIA",300,775),item("** This is a computer generated statement and does not require a signature.",300,680),item("Page No. : 2",550,30)
    ])}]};
}
test("centered SBI: wrapped narration, split DR suffix, 2-digit dates and disclaimer",()=>{
    const data=adaptCenteredSbi(centered(),{includeImportData:true});
    assert.equal(data.validRowCount,2);assert.equal(data.accountLast4,"9012");
    assert.equal(data.stableAccountId,fakeAccount);assert.equal(data.importRows[0].description,"Synthetic credit");
    assert.equal(data.importRows[1].amountPaise,2000);assert.equal(data.importRows[1].balancePaise,108000);
    const plan=importPlan({...data,status:"PREVIEW_READY"},{secret});
    assert.equal(plan.rows.length,2);assert.equal(plan.closingBalance.amountPaise,108000);
    assert.notEqual(plan.evidence.stableAccountId,fakeAccount);
    assert.ok(!JSON.stringify(plan).includes(fakeAccount));
    const broken=centered();const target=broken.pages[0].lines.find(l=>l.text.includes("1080.00"));
    target.items.find(i=>i.text.includes("1080")).text="999.00 CR";
    assert.throws(()=>adaptCenteredSbi(broken),/inconsistent/);
});
test("generic positioned bank PDF detects columns and verifies balance math",()=>{
    const items=[
        item("Axis Bank",200,750),item("Account No : "+fakeAccount,160,710),
        ...["Date","Narration","Debit","Credit","Balance"].map((v,i)=>({...item(v,[30,150,340,430,520][i]+v.length*2,670)})),
        ...["01/01/2025","Synthetic credit","","100.00","1100.00"].flatMap((v,i)=>v?[item(v,[30,150,340,430,520][i]+v.length*2,640)]:[]),
        ...["02/01/2025","Synthetic debit","20.00","","1080.00"].flatMap((v,i)=>v?[item(v,[30,150,340,430,520][i]+v.length*2,610)]:[]),
        item("Page 1 of 1",540,30)
    ];
    const data=adaptBankPdf({pageCount:1,pages:[{number:1,rotation:0,lines:groupPdfLines(items)}]},{includeImportData:true});
    assert.equal(data?.validRowCount,2);assert.equal(data.bankHint,"AXIS");
});
test("CSV preamble detects bank and private full rows; generic import IDs stable",async()=>{
    const csv=Buffer.from("Punjab National Bank\nAccount Number: "+fakeAccount+"\nDate,Particulars,Withdrawal,Deposit,Balance\n01/01/2025,Example,,100,1100\n02/01/2025,Example debit,20,,1080");
    const data=await createStatementPreview(csv,"csv",{includeImportData:true});
    assert.equal(data.bankHint,"PNB");assert.equal(data.importRows.length,2);
    const a=importPlan(data,{secret}),b=importPlan(data,{secret});
    assert.deepEqual(a,b);assert.equal(a.closingBalance.amountPaise,108000);
    const broken={...data,importRows:data.importRows.map((r,i)=>i?{...r,balancePaise:1}:r)};
    assert.equal(importPlan(broken,{secret}).closingBalance,null);
});
test("stage and authenticated commit: ownership, no raw row injection, replay and expiry",async()=>{
    let time=0,calls=0;
    const stage=createStatementStage({now:()=>time,ttl:100,max:8});
    const plan={evidence:{stableAccountId:null},rows:[{sourceRecordId:"synthetic"}],closingBalance:null};
    const id=stage.create("owner",plan);
    const app=express();app.use(express.json());app.use((req,res,next)=>{if(req.headers.authorization)req.user={_id:req.headers.authorization};next();});
    app.post("/",makeImportController({stage,findCompleted:async()=>null,ingest:async input=>{
        calls++;assert.equal(input.selectedWalletId,"a".repeat(24));assert.deepEqual(input.rows,plan.rows);
        return {status:"COMPLETED",summary:{inserted:1},walletId:input.selectedWalletId};
    }}));
    const server=app.listen(0,"127.0.0.1");await once(server,"listening");
    const send=(user,payload)=>fetch("http://127.0.0.1:"+server.address().port,{method:"POST",headers:{"Content-Type":"application/json",...(user?{authorization:user}:{})},body:JSON.stringify(payload)});
    const payload={importId:id,action:"LINK",walletId:"a".repeat(24)};
    try{
        assert.equal((await send("",payload)).status,401);
        assert.equal((await send("other",payload)).status,404);
        assert.equal((await send("owner",{...payload,rows:[]})).status,400);
        assert.equal((await send("owner",{importId:id,action:"CREATE"})).status,422);
        const first=await send("owner",payload);assert.equal(first.status,200);assert.equal((await first.json()).data.summary.inserted,1);
        const retry=await send("owner",payload);assert.equal((await retry.json()).data.duplicateBatch,true);assert.equal(calls,1);
        time=101;assert.equal((await send("owner",payload)).status,404);
    }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test("real statement optional local regression; no private details printed",{
    skip:!process.env.COINFLOW_REAL_SBI_PDF
},async()=>{
    const file=await readFile(process.env.COINFLOW_REAL_SBI_PDF);
    const data=await previewInWorker(Buffer.concat([Buffer.alloc(2),file]),"pdf",undefined,true);
    assert.equal(data.status,"PREVIEW_READY");
    assert.equal(data.validRowCount,123);assert.equal(data.invalidRowCount,0);
    assert.equal(data.importRows.length,123);assert.ok(data.stableAccountId);
    const plan=importPlan(data,{secret});assert.equal(plan.rows.length,123);assert.ok(plan.closingBalance);
});

test("preview HTTP stages full normalized rows without leaking account identity",async()=>{
    const stage=createStatementStage();
    const app=express();
    app.use((req,res,next)=>{req.user={_id:"test-preview-owner"};next();});
    app.post("/",makeStatementPreviewController({stage,planOptions:{secret},resolveAccount:async({evidence})=>({canCreate:!!evidence.stableAccountId})}));
    const server=app.listen(0,"127.0.0.1");await once(server,"listening");
    try{
        const csv=Buffer.from("Punjab National Bank\nAccount Number: "+fakeAccount+"\nDate,Particulars,Withdrawal,Deposit,Balance\n01/01/2025,Example,,100,1100\n02/01/2025,Example debit,20,,1080");
        const response=await fetch("http://127.0.0.1:"+server.address().port+"/?format=csv",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:csv});
        assert.equal(response.status,200);
        const {data}=await response.json();
        assert.equal(data.importRows,undefined);assert.equal(data.stableAccountId,undefined);assert.ok(!JSON.stringify(data).includes(fakeAccount));
        assert.equal(data.accountDiscovery.canCreate,true);
        const permit=stage.acquire("test-preview-owner",data.importId);
        assert.equal(permit.entry.plan.rows.length,2);permit.release();
    }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
