import express from "express";
import {
    MAX_STATEMENT_BYTES, StatementUploadError, inspectStatementBytes,
    createUploadGate, validateUploadHeaders
} from "../utils/statementUpload.util.js";

// Route-specific parser; do not raise the global JSON body limit.
const readBody = express.raw({ type: "application/octet-stream", limit: MAX_STATEMENT_BYTES, inflate: false });
const gate = createUploadGate();
const deadlineMs = 45_000;

function respondError(res, error) {
    if (res.destroyed || res.headersSent) return;
    if (error instanceof StatementUploadError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error?.type === "entity.too.large") return res.status(413).json({ success: false, message: "Statement exceeds the 5 MiB upload limit." });
    if (error?.type === "encoding.unsupported") return res.status(415).json({ success: false, message: "Unsupported request encoding." });
    if (["request.aborted", "request.size.invalid"].includes(error?.type)) return res.status(400).json({ success: false, message: "Incomplete or invalid upload." });
    // Never serialize the body-parser error; it can contain the financial file.
    return res.status(500).json({ success: false, message: "Unable to inspect the statement." });
}

// Mount AFTER the existing router.use(protect) and the app's CSRF policy.
// No parser, database access, file writes or external network calls.
export function inspectStatementUpload(req, res) {
    res.set("Cache-Control", "no-store");
    if (!req.user?._id) return res.status(401).json({ success: false, message: "Authentication required." });
    const format = req.query.format;
    try {
        validateUploadHeaders({
            contentType: req.headers["content-type"],
            contentEncoding: req.headers["content-encoding"],
            contentLength: req.headers["content-length"],
            format
        });
    } catch (error) { res.set("Connection", "close"); return respondError(res, error); }

    const permit = gate.acquire(String(req.user._id));
    if (!permit.ok) {
        res.set("Retry-After", String(permit.retryAfter));
        res.set("Connection", "close");
        return res.status(permit.status).json({ success: false, message: "Statement upload busy. Please retry shortly." });
    }
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        res.off("close", finish);
        permit.release();
    };
    const timer = setTimeout(() => {
        // Stop a stalled request. A client may receive a network error instead of JSON.
        req.destroy();
        finish();
    }, deadlineMs);
    timer.unref?.();
    res.once("close", finish);

    try {
        readBody(req, res, error => {
            try {
                if (finished || res.destroyed) return;
                if (error) return respondError(res, error);
                const data = inspectStatementBytes(req.body, format);
                return res.status(200).json({ success: true, data });
            } catch (error) {
                return respondError(res, error);
            } finally {
                // Best effort to minimize buffer lifetime, not guaranteed memory erasure.
                if (Buffer.isBuffer(req.body)) req.body.fill(0);
                req.body = undefined;
                finish();
            }
        });
    } catch (error) {
        if (Buffer.isBuffer(req.body)) req.body.fill(0);
        req.body = undefined;
        finish();
        return respondError(res, error);
    }
}
