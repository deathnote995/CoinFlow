import { test } from "node:test";
import assert from "node:assert/strict";
import { createStatementPreview } from "../src/services/statementPreview.service.js";
import { previewInWorker } from "../src/services/statementPreviewWorker.service.js";
import { parseCsvTable, normalizeStatementTable } from "../src/utils/statementRows.util.js";

const now = Date.parse("2026-01-01T00:00:00Z");
const run = text => createStatementPreview(Buffer.from(text), "csv", {now});
test("quoted comma, quotes and multiline CSV; paise totals exact, date-only unclassified", async () => {
    const result = await run('Date,Description,Debit,Credit,Balance\r\n01/01/2025,"A, ""quoted""\nmerchant","1,234.56",,900\r\n2025-01-02,Deposit,,0.01,900.01');
    assert.equal(result.rowCount,2);
    assert.equal(result.validRowCount,2);
    assert.equal(result.debitTotalPaise,"123456"); assert.equal(result.creditTotalPaise,"1");
    assert.equal(result.previewRows[0].description,'A, "quoted"\nmerchant');
    assert.equal(result.previewRows[1].rowNumber,4);
    assert.equal(result.previewRows[0].date,"2025-01-01");
    assert.equal(result.previewRows[0].datePrecision,"DATE");
    assert.equal(result.previewRows[0].type,"unclassified");
    assert.equal(result.transactionsImported,0);
});
test("semicolon and TSV, BOM, Indian grouping, explicit direction", async () => {
    const semicolon = await run("\ufeffDate;Narration;Amount;Direction\n31-12-2025;Test;₹1,23,456.78;DR");
    assert.equal(semicolon.previewRows[0].amountPaise,12345678);
    const tabs = await run("Date\tDescription\tDebit\tCredit\n2025-01-01\tExample\t\t25.50");
    assert.equal(tabs.creditTotalPaise,"2550");
});
test("invalid dates, dual/zero amounts, negative, excess precision, malformed grouping, currency", async () => {
    const header = "Date,Description,Debit,Credit,Currency\n";
    const result = await run(header + [
        "2025-02-30,invalid,10,,INR","2027-01-01,future,10,,INR",
        "2025-01-01,both,10,20,INR","2025-01-01,zero,0,0,INR",
        "2025-01-01,negative,-1,,INR","2025-01-01,precision,1.001,,INR",
        '2025-01-01,grouping,"12,34",,INR',"2025-01-01,foreign,10,,USD",
        "2025-01-01,valid,0.01,,INR"
    ].join("\n"));
    assert.equal(result.invalidRowCount,8);
    assert.equal(result.debitTotalPaise,"1");
    assert.equal(result.errors[0].rowNumber,2);
});
test("unsupported headers, ambiguous amount scheme, malformed quotes rejected", async () => {
    for(const text of [
        "Date,Description,Amount\n2025-01-01,test,100",
        "Date,Description,Debit,Credit,Amount,Direction\n2025-01-01,test,100,,100,DR",
        'Date,Description,Debit,Credit\n2025-01-01,"unterminated,100,'
    ]) await assert.rejects(run(text),e=>e.statusCode===422);
});
test("preview and errors bounded, full valid totals still computed", async () => {
    const rows = Array.from({length:60},(_,i)=>"2025-01-01,row"+i+","+(i<30?"1":"-1")+",");
    const result = await run("Date,Description,Debit,Credit\n"+rows.join("\n"));
    assert.equal(result.rowCount,60); assert.equal(result.previewRows.length,25);
    assert.equal(result.errors.length,25); assert.equal(result.debitTotalPaise,"3000");
    assert.equal(result.previewTruncated,true); assert.equal(result.errorsTruncated,true);
});
test("large amounts aggregate without Number precision loss", async () => {
    const result = await run("Date,Description,Debit,Credit\n2025-01-01,a,90071992547409.91,\n2025-01-01,b,90071992547409.91,");
    assert.equal(result.debitTotalPaise,"18014398509481982");
});
test("Excel serial dates, only numeric cells treated as serials; both epochs", () => {
    const table = [{rowNumber:1,cells:["Date","Description","Debit","Credit"]},{rowNumber:2,cells:[{kind:"number",value:"45658"},"Example","100",""]}];
    assert.equal(normalizeStatementTable(table,{now}).previewRows[0].date,"2025-01-01");
    assert.equal(normalizeStatementTable(table,{now,date1904:true}).invalidRowCount,1); // 2029, future
    table[1].cells[0]={kind:"number",value:"0"};
    assert.equal(normalizeStatementTable(table,{now,date1904:true}).previewRows[0].date,"1904-01-01");
    table[1].cells[0]="45658";
    assert.equal(normalizeStatementTable(table,{now}).invalidRowCount,1);
});
test("CSV row/column limits", () => {
    const text = "Date,Description,Debit,Credit\n" + "2025-01-01,a,1,\n".repeat(2001);
    assert.throws(()=>parseCsvTable(Buffer.from(text)),e=>e.statusCode===422);
    assert.throws(()=>parseCsvTable(Buffer.from("Date,Description,Debit,Credit\n2025-01-01,a,1,"+",".repeat(32))),e=>e.statusCode===422);
});
test("PDF preview rejects a missing binary envelope", async () => {
    await assert.rejects(createStatementPreview(Buffer.from("%PDF-1.7\n"),"pdf"), e=>e.statusCode===400);
});
test("worker CSV happy path and cancelled request", async () => {
    const bytes=Buffer.from("Date,Description,Debit,Credit\n2025-01-01,test,1,");
    const data=await previewInWorker(bytes,"csv");
    assert.equal(data.debitTotalPaise,"100");
    const ctrl=new AbortController(); ctrl.abort();
    await assert.rejects(previewInWorker(bytes,"csv",ctrl.signal),e=>e.statusCode===400);
});
