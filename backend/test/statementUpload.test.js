import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectStatementBytes, validateUploadHeaders, createUploadGate, MAX_STATEMENT_BYTES } from "../src/utils/statementUpload.util.js";

// Minimal synthetic ZIP-shaped fixture, intentionally NOT a valid workbook.
// No real financial data. The inspector does not validate XML/CRC or parse rows.
function zip(names, { declared = 0, flags = 0 } = {}) {
    const locals = [], central = [];
    let offset = 0;
    for (const name of names) {
        const n = Buffer.from(name);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50);
        local.writeUInt16LE(n.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50);
        entry.writeUInt16LE(flags, 8);
        entry.writeUInt32LE(declared, 24);
        entry.writeUInt16LE(n.length, 28);
        entry.writeUInt32LE(offset, 42);
        locals.push(local, n); central.push(entry, n);
        offset += local.length + n.length;
    }
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10);
    end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, directory, end]);
}
const names = ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"];
const reject = (fn, status) => assert.throws(fn, error => error.statusCode === status);
test("CSV format check returns metadata only, not financial content", () => {
    const csv = Buffer.from("Date,Description,Debit\n2025-01-01,Synthetic,100");
    assert.deepEqual(inspectStatementBytes(csv, "csv"), {
        format: "csv", sizeBytes: csv.length, status: "FORMAT_CHECK_PASSED", parsingPerformed: false, transactionsImported: 0
    });
});
test("CSV BOM and semicolon format accepted", () => {
    assert.equal(inspectStatementBytes(Buffer.from("\ufeffDate;Debit\r\n2025-01-01;100"), "csv").format, "csv");
});
test("PDF header accepted, not claimed valid or parsed", () => {
    assert.equal(inspectStatementBytes(Buffer.from("%PDF-1.7\nsynthetic"), "pdf").parsingPerformed, false);
});
test("XLSX container indicators checked without decompression", () => {
    assert.equal(inspectStatementBytes(zip(names), "xlsx").format, "xlsx");
});
test("empty, too-large, and unsupported files rejected", () => {
    reject(() => inspectStatementBytes(Buffer.alloc(0), "csv"), 400);
    reject(() => inspectStatementBytes(Buffer.alloc(MAX_STATEMENT_BYTES + 1), "csv"), 413);
    reject(() => inspectStatementBytes(Buffer.from("test"), "exe"), 415);
});
test("renamed binaries and non-UTF8 CSV rejected", () => {
    reject(() => inspectStatementBytes(Buffer.from("not a pdf"), "pdf"), 422);
    reject(() => inspectStatementBytes(Buffer.from([0xff, 0x2c, 0x0a]), "csv"), 422);
    reject(() => inspectStatementBytes(Buffer.from("a,b\n\x00c"), "csv"), 422);
    reject(() => inspectStatementBytes(Buffer.from("<html>hello,\n</html>"), "csv"), 422);
});
test("generic and malformed ZIPs rejected", () => {
    reject(() => inspectStatementBytes(zip(["text.txt"]), "xlsx"), 422);
    reject(() => inspectStatementBytes(zip(names).subarray(0, 40), "xlsx"), 422);
});
test("dangerous ZIP markers, declared expansion and encryption rejected", () => {
    for (const name of ["../test", "xl/vbaProject.bin", "xl/embeddings/file.bin", names[0]]) {
        reject(() => inspectStatementBytes(zip([...names, name]), "xlsx"), 422);
    }
    reject(() => inspectStatementBytes(zip(names, {declared: 20 * 1024 * 1024}), "xlsx"), 422);
    reject(() => inspectStatementBytes(zip(names, {flags: 1}), "xlsx"), 422);
});
test("only supported transport and format allowed, before reading body", () => {
    const good = { contentType: "application/octet-stream", format: "pdf", contentLength: "100" };
    assert.doesNotThrow(() => validateUploadHeaders(good));
    reject(() => validateUploadHeaders({...good, contentType:"application/json"}), 415);
    reject(() => validateUploadHeaders({...good, contentEncoding:"gzip"}), 415);
    reject(() => validateUploadHeaders({...good, format:["pdf","csv"]}), 415);
    reject(() => validateUploadHeaders({...good, contentLength:"-1"}), 400);
    reject(() => validateUploadHeaders({...good, contentLength:"0"}), 400);
    reject(() => validateUploadHeaders({...good, contentLength:String(MAX_STATEMENT_BYTES+1)}), 413);
});
test("gate enforces per-user single upload, cooldown and global concurrency; release idempotent", () => {
    let tick = 100;
    const gate = createUploadGate({now:() => tick});
    const a = gate.acquire("A"); assert.equal(a.ok, true);
    assert.equal(gate.acquire("A").status, 429);
    const b = gate.acquire("B"); assert.equal(b.ok, true);
    assert.equal(gate.acquire("C").status, 503);
    a.release(); a.release();
    assert.equal(gate.acquire("A").status, 429);
    tick += 3001;
    assert.equal(gate.acquire("A").ok, true);
    assert.equal(gate.acquire("C").status, 503);
    b.release();
    assert.equal(gate.acquire("C").ok, true);
});
test("gate tracks bounded number of owner cooldowns", () => {
    let tick = 0;
    const gate = createUploadGate({maxTracked:1, now:()=>tick});
    gate.acquire("A").release();
    assert.equal(gate.acquire("B").status, 503);
    tick += 3001;
    assert.equal(gate.acquire("B").ok, true);
});
