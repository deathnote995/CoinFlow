// Requires the installed yauzl and saxes packages; synthetic files only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createStatementPreview } from "../src/services/statementPreview.service.js";
import { previewInWorker } from "../src/services/statementPreviewWorker.service.js";
const sample = name => readFile(new URL("../../samples/"+name, import.meta.url));
test("real Excel workbook: dates, exact amounts, reference leading zeros, no import",async()=>{
    const result=await createStatementPreview(await sample("synthetic-statement.xlsx"),"xlsx");
    assert.equal(result.validRowCount,2);
    assert.equal(result.previewRows[0].date,"2025-01-01");
    assert.equal(result.previewRows[0].referenceId,"001234");
    assert.equal(result.debitTotalPaise,"10000");
    assert.equal(result.creditTotalPaise,"50000");
    assert.equal(result.transactionsImported,0);
});
test("formula cells and multiple sheets rejected",async()=>{
    await assert.rejects(createStatementPreview(await sample("rejected-formula.xlsx"),"xlsx"),e=>e.statusCode===422);
    await assert.rejects(createStatementPreview(await sample("rejected-multiple-sheets.xlsx"),"xlsx"),e=>e.statusCode===422);
});
test("XLSX worker integration",async()=>{
    const result=await previewInWorker(await sample("synthetic-statement.xlsx"),"xlsx");
    assert.equal(result.validRowCount,2);
});
