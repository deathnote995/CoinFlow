import { MAX_PDF_REQUEST_BYTES } from "../utils/statementPdf.util.js";
import { Worker } from "node:worker_threads";
import { StatementUploadError, MAX_STATEMENT_BYTES } from "../utils/statementUpload.util.js";

// Explicit worker termination isolates bounded parsing from the HTTP event loop.
// Resource limits do not bound all native allocations; archive byte caps also apply.
export async function previewInWorker(bytes, format, signal, includeImportData = false) {
    if (signal?.aborted) throw new StatementUploadError("Upload cancelled.", 400);
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new StatementUploadError("The statement is empty or missing.", 400);
    if (bytes.length > (format === "pdf" ? MAX_PDF_REQUEST_BYTES : MAX_STATEMENT_BYTES)) throw new StatementUploadError("Statement exceeds the 5 MiB upload limit.", 413);
    const copy = Uint8Array.from(bytes);
    const worker = new Worker(new URL("../workers/statementPreview.worker.js", import.meta.url), {
        workerData: {bytes:copy.buffer, format, includeImportData}, transferList:[copy.buffer],
        env:{}, execArgv:[], stdout:true, stderr:true,
        resourceLimits:{maxOldGenerationSizeMb:96,maxYoungGenerationSizeMb:16,stackSizeMb:4}
    });
    // Do not forward third-party log output from financial documents.
    worker.stdout.resume(); worker.stderr.resume();
    let timer, cancel;
    try {
        return await new Promise((resolve, reject) => {
            cancel = () => reject(new StatementUploadError("Upload cancelled.", 400));
            timer = setTimeout(() => reject(new StatementUploadError("Statement parsing exceeded the time limit.", 422)), 12_000);
            worker.once("message", result => {
                if (result?.ok === true) resolve(result.data);
                else reject(new StatementUploadError(result?.message || "Unable to parse statement.", result?.status || 500, result?.code));
            });
            worker.once("error", () => reject(new StatementUploadError("Unable to parse statement.", 422)));
            worker.once("exit", () => reject(new StatementUploadError("Statement parser stopped.", 422)));
            signal?.addEventListener("abort", cancel, {once:true});
            if (signal?.aborted) cancel();
        });
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort",cancel);
        await worker.terminate();
    }
}
