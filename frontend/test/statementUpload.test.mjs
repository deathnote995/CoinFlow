import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Load real API client with Vite env replaced only in this Node-only test.
const source = (await readFile(new URL("../src/services/apiClient.js", import.meta.url), "utf8"))
    .replace("import.meta.env.VITE_BACKEND_API", "undefined");
const clientUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const client = await import(clientUrl);
const uploadSource = (await readFile(new URL("../src/services/statementUploadApi.js", import.meta.url), "utf8"))
    .replace('"./apiClient.js"', JSON.stringify(clientUrl));
const upload = await import("data:text/javascript;base64," + Buffer.from(uploadSource).toString("base64"));
test("client validates extension/size and sends raw File, not JSON", async () => {
    const file = new File(["Date,Debit\n2025-01-01,100"], "synthetic.CSV");
    assert.equal(upload.validateStatementFile(file), "csv");
    assert.throws(() => upload.validateStatementFile(new File(["x"], "test.exe")));
    assert.throws(() => upload.validateStatementFile(new File([], "test.csv")));
    const original = globalThis.fetch;
    try {
        globalThis.fetch = async (url, options) => {
            assert.match(url, /statements\/inspect\?format=csv$/);
            assert.equal(options.credentials, "include");
            assert.equal(options.headers["Content-Type"], "application/octet-stream");
            assert.equal(options.body, file);
            return new Response(JSON.stringify({success:true,data:{format:"csv",sizeBytes:file.size,status:"FORMAT_CHECK_PASSED",parsingPerformed:false,transactionsImported:0}}), {status:200});
        };
        assert.equal((await upload.inspectStatement(file)).transactionsImported, 0);
    } finally { globalThis.fetch = original; }
});
test("existing JSON and GET behavior unchanged, binary 401 still clears session", async () => {
    const original = globalThis.fetch;
    try {
        globalThis.fetch = async (_, options) => {
            assert.equal(options.headers["Content-Type"], "application/json");
            assert.equal(options.body, '{"amount":"10.00"}');
            return new Response('{"success":true}');
        };
        await client.apiRequest("/transactions", {method:"POST",payload:{amount:"10.00"}});
        globalThis.fetch = async (_, options) => {
            assert.equal(options.body, undefined); assert.deepEqual(options.headers, {});
            return new Response('{"success":true}');
        };
        await client.apiRequest("/wallets");
        let unauthorized = 0;
        client.setUnauthorizedHandler(() => unauthorized++);
        globalThis.fetch = async () => new Response('{"message":"Authentication required."}',{status:401});
        await assert.rejects(upload.inspectStatement(new File(["x"],"test.pdf")), e => e.status === 401);
        assert.equal(unauthorized, 1);
    } finally { globalThis.fetch = original; client.setUnauthorizedHandler(null); }
});
