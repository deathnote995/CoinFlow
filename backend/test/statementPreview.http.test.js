// Uses existing Express dependency; fake authentication only within test app.
import express from "express";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { inspectStatementUpload,previewStatementUpload } from "../src/controllers/statementUpload.controller.js";
test("preview route: auth, valid CSV, invalid rows, PDF envelope rejection, existing inspect behavior",async()=>{
    const app=express(); app.use(express.json());
    let counter=0;
    app.use((req,res,next)=>{if(req.headers.authorization==="TEST_ONLY")req.user={_id:String(++counter)};next();});
    app.post("/inspect",inspectStatementUpload);
    app.post("/preview",previewStatementUpload);
    const server=app.listen(0,"127.0.0.1");
    await once(server,"listening");
    const url="http://127.0.0.1:"+server.address().port;
    const csv="Date,Description,Debit,Credit\n2025-01-01,Example,10,\n2025-02-30,Invalid,5,";
    const send=(route,format,body,auth="TEST_ONLY")=>fetch(url+route+"?format="+format,{method:"POST",body,headers:{"Content-Type":"application/octet-stream",authorization:auth}});
    try{
        let response=await send("/preview","csv",csv,""); assert.equal(response.status,401); await response.json();
        response=await send("/preview","csv",csv); assert.equal(response.status,200);
        assert.equal(response.headers.get("cache-control"),"no-store");
        const data=(await response.json()).data;
        assert.equal(data.validRowCount,1);assert.equal(data.invalidRowCount,1);assert.equal(data.transactionsImported,0);
        response=await send("/preview","pdf","%PDF-1.7\n");assert.equal(response.status,400);await response.json();
        const encrypted = await readFile(new URL("../../samples/synthetic-protected-statement.pdf",import.meta.url));
        response=await send("/preview","pdf",Buffer.concat([Buffer.from([0,0]),encrypted]));
        assert.equal(response.status,422);assert.equal((await response.json()).code,"PDF_PASSWORD_REQUIRED");
        const password=Buffer.from("CoinFlow123!");
        response=await send("/preview","pdf",Buffer.concat([Buffer.from([0,password.length]),password,encrypted]));
        assert.equal(response.status,200);assert.equal((await response.json()).data.status,"PDF_TEXT_READY");
        response=await send("/inspect","pdf",encrypted);assert.equal((await response.json()).data.status,"FORMAT_CHECK_PASSED");
        response=await send("/inspect","csv",csv);assert.equal((await response.json()).data.status,"FORMAT_CHECK_PASSED");
    } finally {server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
});
