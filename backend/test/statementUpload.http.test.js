// Run with the existing backend's installed Express dependency.
// Test-only auth stub: actual cookie auth/CSRF are tested via the real app separately.
import express from "express";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { inspectStatementUpload } from "../src/controllers/statementUpload.controller.js";
import { MAX_STATEMENT_BYTES } from "../src/utils/statementUpload.util.js";

test("real HTTP upload middleware: metadata-only success, rejects invalid transport and content", async () => {
    const app = express();
    app.use(express.json());
    let counter = 0;
    app.post("/inspect", (req, res, next) => {
        if (req.headers.authorization === "TEST_ONLY") req.user = {_id: String(++counter)};
        next();
    }, inspectStatementUpload);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + "/inspect";
    const send = (format, body, headers = {}) => fetch(url + "?format=" + format, {
        method:"POST", body, headers:{"Content-Type":"application/octet-stream", authorization:"TEST_ONLY", ...headers}
    });
    try {
        let response = await send("csv", "a,b\n1,2", {authorization:""});
        assert.equal(response.status, 401); await response.json();
        response = await send("csv", "a,b\n1,2");
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const receipt = await response.json();
        assert.equal(receipt.data.transactionsImported, 0);
        assert.equal(receipt.data.parsingPerformed, false);
        assert.equal(JSON.stringify(receipt).includes("a,b"), false);
        response = await send("pdf", "not pdf"); assert.equal(response.status, 422); await response.json();
        response = await send("csv", "a,b\n1,2", {"Content-Encoding":"gzip"}); assert.equal(response.status, 415); await response.json();
        response = await send("exe", "a,b\n1,2"); assert.equal(response.status, 415); await response.json();
        response = await send("csv", "{}", {"Content-Type":"application/json"}); assert.equal(response.status, 415); await response.json();
        // Streaming/chunked body: exercise actual express.raw byte limit, not only declared length.
        const body = new ReadableStream({start(controller) {
            controller.enqueue(new Uint8Array(MAX_STATEMENT_BYTES));
            controller.enqueue(new Uint8Array(1)); controller.close();
        }});
        response = await fetch(url + "?format=csv", {
            method:"POST", duplex:"half", body, headers:{"Content-Type":"application/octet-stream", authorization:"TEST_ONLY"}
        });
        assert.equal(response.status, 413); await response.json();
    } finally {
        server.closeAllConnections?.();
        await new Promise(resolve => server.close(resolve));
    }
});
