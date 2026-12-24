import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {unpackPdfRequest,groupPdfLines,summarizePdfLayout,MAX_PDF_REQUEST_BYTES} from "../src/utils/statementPdf.util.js";
import {previewInWorker} from "../src/services/statementPreviewWorker.service.js";
const load = name => readFile(new URL("../../samples/"+name,import.meta.url));
const envelope = (file,password="") => {
    const encoded=Buffer.from(password,"utf8"), prefix=Buffer.alloc(2);
    prefix.writeUInt16BE(encoded.length);
    return Buffer.concat([prefix,encoded,file]);
};
test("PDF envelope preserves exact password and enforces byte boundaries",async()=>{
    const file=await load("synthetic-statement.pdf");
    for (const password of ["","  test  ","\uFEFFपरीक्षण","x".repeat(256)]) {
        const decoded=unpackPdfRequest(envelope(file,password));
        assert.equal(decoded.password,password);assert.deepEqual(decoded.file,file);
    }
    assert.throws(()=>unpackPdfRequest(envelope(file,"é".repeat(129))),/envelope/);
    assert.throws(()=>unpackPdfRequest(Buffer.concat([Buffer.from([0,1,255]),file])),/encoding/);
    assert.throws(()=>unpackPdfRequest(file),/envelope/);
    assert.throws(()=>unpackPdfRequest(Buffer.from([0,0])),/envelope/);
    const over=Buffer.alloc(MAX_PDF_REQUEST_BYTES+1);
    assert.throws(()=>unpackPdfRequest(over),/5 MiB/);
});
test("position grouping orders rows and columns and caps output",()=>{
    const lines=groupPdfLines([{text:"Debit",x:200,y:100},{text:"Date",x:20,y:101},{text:"10",x:200,y:80}]);
    assert.deepEqual(lines.map(line=>line.text),["Date Debit","10"]);
    const long=groupPdfLines([{text:"x".repeat(501),x:0,y:500},...Array.from({length:45},(_,i)=>({text:"row",x:0,y:400-i*5}))]);
    const result=summarizePdfLayout({pageCount:2,pages:[{number:1,rotation:0,lines:long},{number:2,rotation:0,lines:[]}]},123);
    assert.equal(result.previewLines.length,40);assert.equal(result.previewLines[0].text.length,500);
    assert.equal(result.truncated,true);assert.equal(result.textPageCount,1);assert.equal(result.transactionsImported,0);
});
test("PDF worker parses plaintext and encrypted PDF; reports password errors and no-text files",async()=>{
    const plain=await load("synthetic-statement.pdf");
    const encrypted=await load("synthetic-protected-statement.pdf");
    const scanned=await load("synthetic-no-text.pdf");
    const result=await previewInWorker(envelope(plain),"pdf");
    assert.equal(result.status,"PDF_TEXT_READY");assert.equal(result.sizeBytes,plain.length);
    assert.equal(result.transactionsImported,0);assert.equal(result.pageCount,1);
    assert.ok(result.previewLines.some(line=>line.text.includes("Sample purchase")));
    await assert.rejects(previewInWorker(envelope(encrypted),"pdf"),error=>error.statusCode===422 && error.code==="PDF_PASSWORD_REQUIRED");
    await assert.rejects(previewInWorker(envelope(encrypted,"wrong"),"pdf"),error=>error.statusCode===422 && error.code==="PDF_PASSWORD_INCORRECT");
    const unlocked=await previewInWorker(envelope(encrypted,"CoinFlow123!"),"pdf");
    assert.equal(unlocked.status,"PDF_TEXT_READY");assert.deepEqual(unlocked.previewLines,result.previewLines);
    await assert.rejects(previewInWorker(envelope(scanned),"pdf"),error=>error.code==="PDF_TEXT_NOT_FOUND");
});
