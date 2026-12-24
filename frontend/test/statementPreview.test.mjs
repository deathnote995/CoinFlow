import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=(await readFile(new URL("../src/services/apiClient.js",import.meta.url),"utf8")).replace("import.meta.env.VITE_BACKEND_API","undefined");
const clientUrl="data:text/javascript;base64,"+Buffer.from(source).toString("base64");
const uploadSource=(await readFile(new URL("../src/services/statementUploadApi.js",import.meta.url),"utf8")).replace('"./apiClient.js"',JSON.stringify(clientUrl));
const upload=await import("data:text/javascript;base64,"+Buffer.from(uploadSource).toString("base64"));
test("preview endpoint sends file as binary and rejects false import claims",async()=>{
    const file=new File(["Date,Description,Debit,Credit\n2025-01-01,a,1,"],"sample.csv");
    const good={status:"PREVIEW_READY",sizeBytes:file.size,format:"csv",parsingPerformed:true,transactionsImported:0,rowCount:1,validRowCount:1,invalidRowCount:0,previewRows:[{}],errors:[],debitTotalPaise:"100",creditTotalPaise:"0"};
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
