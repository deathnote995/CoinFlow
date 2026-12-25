import express from "express";
import { MAX_PDF_REQUEST_BYTES } from "../utils/statementPdf.util.js";
import { previewInWorker } from "../services/statementPreviewWorker.service.js";
import {
    MAX_STATEMENT_BYTES, StatementUploadError, inspectStatementBytes,
    createUploadGate, validateUploadHeaders
} from "../utils/statementUpload.util.js";
import { importPlan, BANK_NAMES } from "../utils/statementImportPlan.util.js";
import { statementStage } from "../services/statementStage.service.js";
import { resolveStatementAccount } from "../services/statementAccountDiscovery.service.js";

// Route-specific parser; do not raise the global JSON body limit.
const readBody = express.raw({ type: "application/octet-stream", limit: MAX_STATEMENT_BYTES, inflate: false });
const readPdfBody = express.raw({ type: "application/octet-stream", limit: MAX_PDF_REQUEST_BYTES, inflate: false });
const gate = createUploadGate();
const deadlineMs = 45_000;

function respondError(res, error) {
    if (res.destroyed || res.headersSent) return;
    if (error instanceof StatementUploadError) {
        return res.status(error.statusCode).json({ success: false, message: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    if (error?.type === "entity.too.large") return res.status(413).json({ success: false, message: "Statement exceeds the 5 MiB upload limit." });
    if (error?.type === "encoding.unsupported") return res.status(415).json({ success: false, message: "Unsupported request encoding." });
    if (["request.aborted", "request.size.invalid"].includes(error?.type)) return res.status(400).json({ success: false, message: "Incomplete or invalid upload." });
    // Never serialize the body-parser error; it can contain the financial file.
    return res.status(500).json({ success: false, message: "Unable to inspect the statement." });
}

// Mount AFTER the existing router.use(protect)
// and the app's CSRF policy.
//
// Account discovery performs read-only database queries.
// No wallet creation, transaction writes, file writes
// or external network calls.
function handleStatementUpload(req, res, preview, {resolveAccount = resolveStatementAccount, stage = statementStage, planOptions = {}} = {}) {
    res.set("Cache-Control", "no-store");
    if (!req.user?._id) return res.status(401).json({ success: false, message: "Authentication required." });
    const format = req.query.format;
    if (preview && !["csv", "xlsx", "pdf"].includes(format)) {
        res.set("Connection", "close");
        return res.status(415).json({ success: false, message: "Choose a CSV, XLSX or PDF statement." });
    }
    try {
        validateUploadHeaders({
            contentType: req.headers["content-type"],
            contentEncoding: req.headers["content-encoding"],
            contentLength: req.headers["content-length"],
            format, maxBytes: preview && format === "pdf" ? MAX_PDF_REQUEST_BYTES : MAX_STATEMENT_BYTES
        });
    } catch (error) { res.set("Connection", "close"); return respondError(res, error); }

    const permit = gate.acquire(String(req.user._id));
    if (!permit.ok) {
        res.set("Retry-After", String(permit.retryAfter));
        res.set("Connection", "close");
        return res.status(permit.status).json({ success: false, message: "Statement upload busy. Please retry shortly." });
    }
    let finished = false;
    let parsing = false;
    const cancellation = new AbortController();
    const onClose = () => {
        cancellation.abort();
        if (!parsing) finish();
    };
    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        res.off("close", onClose);
        permit.release();
    };
    const timer = setTimeout(() => {
        // Stop a stalled request. A client may receive a network error instead of JSON.
        req.destroy();
        finish();
    }, deadlineMs);
    timer.unref?.();
    res.once("close", onClose);

    try {
        (preview && format === "pdf" ? readPdfBody : readBody)(req, res, async error => {
            try {
                if (finished || res.destroyed) return;
                if (error) return respondError(res, error);
                let data;
                if (preview) {
                    // Keep the existing shared concurrency permit until the
                    // worker terminates, including on client disconnect.
                    parsing = true;
                    clearTimeout(timer);
                    if (!Buffer.isBuffer(req.body)) throw new StatementUploadError("The statement is empty or missing.", 400);
                    data = await previewInWorker(req.body, format, cancellation.signal, true);

                    const plan = importPlan(data,planOptions);
                    // Internal normalized rows and full account identity must never
                    // be present in the client-visible response.
                    delete data.importRows;
                    delete data.stableAccountId;
                    delete data.accountType;
                    if(plan&&!cancellation.signal.aborted) {
                        data.accountDiscovery=await resolveAccount({
                            userId:req.user._id,accountHint:{
                                institutionCode:data.bankHint??null,
                                institutionName:BANK_NAMES[data.bankHint]??null,
                                accountLast4:data.accountLast4??null
                            }, evidence:plan.evidence
                        });
                        data.importId=stage.create(req.user._id,plan);
                        data.closingBalance=plan.closingBalance;
                    } else data.accountDiscovery=null;
                } else {
                    data = inspectStatementBytes(req.body, format);
                }
                if (!res.destroyed && !cancellation.signal.aborted) return res.status(200).json({ success: true, data });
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

export const inspectStatementUpload = (req, res) => handleStatementUpload(req, res, false);
export const makeStatementPreviewController = (dependencies = {}) => (req,res) => handleStatementUpload(req,res,true,dependencies);
export const previewStatementUpload = makeStatementPreviewController();
