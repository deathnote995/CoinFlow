// Uses existing Express dependency; fake authentication only within test app.
import express from "express";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { inspectStatementUpload,previewStatementUpload } from "../src/controllers/statementUpload.controller.js";
test("preview route: auth, valid CSV, invalid rows, PDF rejection, existing inspect behavior",async()=>{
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
        response=await send("/preview","pdf","%PDF-1.7\n");assert.equal(response.status,415);await response.json();
        response=await send("/inspect","csv",csv);assert.equal((await response.json()).data.status,"FORMAT_CHECK_PASSED");
    } finally {server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
});
