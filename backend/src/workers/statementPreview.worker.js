import { parentPort, workerData } from "node:worker_threads";
import { createStatementPreview } from "../services/statementPreview.service.js";
import { StatementUploadError } from "../utils/statementUpload.util.js";

const bytes = Buffer.from(workerData.bytes);
try {
    const data = await createStatementPreview(bytes, workerData.format, {includeImportData:workerData.includeImportData===true});
    parentPort.postMessage({ok:true,data});
} catch (error) {
    // No XML/CSV parser messages, stack traces or raw data in error response.
    parentPort.postMessage({ok:false,status:error instanceof StatementUploadError ? error.statusCode : 500,
        code:error instanceof StatementUploadError ? error.code : undefined,
        message:error instanceof StatementUploadError ? error.message : "Unable to parse statement."});
} finally { bytes.fill(0); }
