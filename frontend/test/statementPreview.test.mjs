import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=(await readFile(new URL("../src/services/apiClient.js",import.meta.url),"utf8")).replace("import.meta.env.VITE_BACKEND_API","undefined");
const clientUrl="data:text/javascript;base64,"+Buffer.from(source).toString("base64");
const uploadSource=(await readFile(new URL("../src/services/statementUploadApi.js",import.meta.url),"utf8")).replace('"./apiClient.js"',JSON.stringify(clientUrl));
const upload=await import("data:text/javascript;base64,"+Buffer.from(uploadSource).toString("base64"));
test("preview endpoint sends file as binary and rejects false import claims",async()=>{
    const file=new File(["Date,Description,Debit,Credit\n2025-01-01,a,1,"],"sample.csv");
    const good={status:"PREVIEW_READY",sizeBytes:file.size,format:"csv",parsingPerformed:true,transactionsImported:0,rowCount:1,validRowCount:1,invalidRowCount:0,adapter:"GENERIC_INR_V1",bankHint:null,accountLast4:null,previewRows:[{rowNumber:2,date:"2025-01-01",description:"Example",direction:"DEBIT",type:"unclassified",amountPaise:100,balancePaise:null}],errors:[],debitTotalPaise:"100",creditTotalPaise:"0"};
    const original=globalThis.fetch;
    try {
        globalThis.fetch=async(url,options)=>{
            assert.match(url,/statements\/preview\?format=csv$/); assert.equal(options.body,file);
            assert.equal(options.credentials,"include");assert.equal(options.headers["Content-Type"],"application/octet-stream");
            return new Response(JSON.stringify({success:true,data:good}));
        };
        assert.equal((await upload.previewStatement(file)).validRowCount,1);
        globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:{...good,transactionsImported:1}}));
        await assert.rejects(upload.previewStatement(file));
        await assert.rejects(upload.previewStatement(new File(["%PDF-1.7"],"sample.pdf")),/PDF parsing/);
    } finally {globalThis.fetch=original;}
});
test("PDF request carries length-prefixed password only in body and propagates 422",async()=>{
    const file=new File(["%PDF-1.7\n"],"example.pdf");
    const password=" passé ";
    const good={status:"PDF_TEXT_READY",format:"pdf",sizeBytes:file.size,parsingPerformed:true,transactionsImported:0,pageCount:1,textPageCount:1,lineCount:1,previewLines:[{page:1,text:"Sample"}],truncated:false,complexLayout:false};
    const original=globalThis.fetch;
    try {
        globalThis.fetch=async(url,options)=>{
            assert.match(url,/statements\/preview\?format=pdf$/);
            assert.equal(options.credentials,"include");
            assert.equal(options.headers["Content-Type"],"application/octet-stream");
            assert.ok(!JSON.stringify(options.headers).includes(password));
            const body=new Uint8Array(await options.body.arrayBuffer());
            const length=new DataView(body.buffer).getUint16(0);
            assert.equal(new TextDecoder().decode(body.slice(2,2+length)),password);
            assert.deepEqual(body.slice(2+length),new Uint8Array(await file.arrayBuffer()));
            return new Response(JSON.stringify({success:true,data:good}));
        };
        assert.equal((await upload.previewPdfStatement(file,password)).pageCount,1);
        await assert.rejects(upload.previewPdfStatement(file,"é".repeat(129)),/256/);
        globalThis.fetch=async()=>new Response(JSON.stringify({success:false,message:"Incorrect password.",code:"PDF_PASSWORD_INCORRECT"}),{status:422});
        await assert.rejects(upload.previewPdfStatement(file,"wrong"),error=>error.status===422&&error.data.code==="PDF_PASSWORD_INCORRECT");
        globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:{...good,transactionsImported:1}}));
        await assert.rejects(upload.previewPdfStatement(file));
    } finally {globalThis.fetch=original;}
});
test("recognized PDF accepts normalized rows but rejects invalid financial result",async()=>{
    const file=new File(["%PDF-1.7\n"],"example.pdf");
    const good={status:"PREVIEW_READY",format:"pdf",sizeBytes:file.size,parsingPerformed:true,transactionsImported:0,
        adapter:"SBI_STYLE_V1",bankHint:"SBI",accountLast4:"4821",rowCount:1,validRowCount:1,invalidRowCount:0,
        previewRows:[{rowNumber:1,date:"2025-01-01",description:"Example",direction:"DEBIT",type:"unclassified",amountPaise:100,balancePaise:900}],
        errors:[],debitTotalPaise:"100",creditTotalPaise:"0"};
    const original=globalThis.fetch;
    try {
        globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:good}));
        assert.equal((await upload.previewPdfStatement(file)).adapter,"SBI_STYLE_V1");
        for(const bad of [{...good,transactionsImported:1},{...good,accountLast4:"12345678"},
            {...good,previewRows:[{...good.previewRows[0],amountPaise:1.5}]}]){
            globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:bad}));
            await assert.rejects(upload.previewPdfStatement(file),/Unexpected/);
        }
    }finally{globalThis.fetch=original;}
});
