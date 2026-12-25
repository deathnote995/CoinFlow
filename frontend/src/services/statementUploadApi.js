import { apiRequest } from "./apiClient.js";

export const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;

export function validateStatementFile(file) {
    if (!(file instanceof Blob) || typeof file.name !== "string") throw new Error("Choose a statement file.");
    const format = file.name.split(".").at(-1).toLowerCase();
    if (!file.name.includes(".") || !["csv", "xlsx", "pdf"].includes(format)) {
        throw new Error("Choose a CSV, XLSX or PDF file.");
    }
    if (!file.size) throw new Error("The selected file is empty.");
    if (file.size > MAX_STATEMENT_BYTES) throw new Error("The selected file exceeds 5 MiB.");
    return format;
}

export async function inspectStatement(file, signal) {
    const format = validateStatementFile(file);
    const response = await apiRequest(`/transactions/statements/inspect?format=${format}`, {
        method: "POST", rawBody: file, protectedRequest: true, signal
    });
    if (!response?.success || response.data?.status !== "FORMAT_CHECK_PASSED" ||
        response.data.format !== format || response.data.sizeBytes !== file.size ||
        response.data.parsingPerformed !== false || response.data.transactionsImported !== 0) {
        throw new Error("Unexpected statement inspection response.");
    }
    return response.data;
}


function validTransactionPreview(data, format, sizeBytes) {
    return data?.status === "PREVIEW_READY" && data.format === format &&
        data.sizeBytes === sizeBytes && data.parsingPerformed === true && data.transactionsImported === 0 &&
        ["GENERIC_INR_V1","SBI_STYLE_V1","BANK_TABLE_V1","BANK_PDF_V1"].includes(data.adapter) &&
        (format !== "pdf" || ["SBI_STYLE_V1","BANK_PDF_V1"].includes(data.adapter)) &&
        (data.bankHint === null || ["SBI","AXIS","PNB","HDFC","ICICI","UCO","UNION","BOB","KOTAK","CANARA"].includes(data.bankHint)) &&
        (data.accountLast4 === null || (typeof data.accountLast4 === "string" && /^\d{4}$/.test(data.accountLast4))) &&
        (data.importBlockedReason === undefined || (typeof data.importBlockedReason === "string" && data.importBlockedReason.length <= 500 && !data.importId && !data.accountDiscovery)) &&
        Number.isInteger(data.rowCount) && data.rowCount >= 1 && data.rowCount <= 2000 &&
        Number.isInteger(data.validRowCount) && Number.isInteger(data.invalidRowCount) &&
        data.validRowCount >= 0 && data.invalidRowCount >= 0 &&
        data.validRowCount + data.invalidRowCount === data.rowCount &&
        Array.isArray(data.previewRows) && data.previewRows.length === Math.min(25,data.validRowCount) &&
        data.previewRows.every(row=>Number.isInteger(row?.rowNumber) && row.rowNumber>0 &&
            typeof row.date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) &&
            typeof row.description==="string" && row.description.length<=500 &&
            ["DEBIT","CREDIT"].includes(row.direction) && row.type==="unclassified" &&
            Number.isSafeInteger(row.amountPaise) && row.amountPaise>0 &&
            (row.balancePaise===null || Number.isSafeInteger(row.balancePaise))) &&
        Array.isArray(data.errors) && data.errors.length === Math.min(25,data.invalidRowCount) &&
        data.errors.every(error=>Number.isInteger(error?.rowNumber) && typeof error.message==="string") &&
        typeof data.debitTotalPaise === "string" && typeof data.creditTotalPaise === "string" &&
        /^\d+$/.test(data.debitTotalPaise) && /^\d+$/.test(data.creditTotalPaise);
}

export async function previewStatement(file, signal) {
    const format = validateStatementFile(file);
    if (format === "pdf") throw new Error("PDF parsing uses previewPdfStatement.");
    const response = await apiRequest(`/transactions/statements/preview?format=${format}`, {
        method: "POST", rawBody: file, protectedRequest: true, signal
    });
    const data = response?.data;
    if (!response?.success || !validTransactionPreview(data, format, file.size)) {
        throw new Error("Unexpected statement preview response.");
    }
    return data;
}

// PDF preview uses a length-prefixed binary body; no password in the URL,
// headers, browser storage or CoinFlow authentication.
export async function previewPdfStatement(file, password = "", signal) {
    if (validateStatementFile(file) !== "pdf") throw new Error("Choose a PDF file.");
    if (typeof password !== "string") throw new Error("Invalid PDF password.");
    const encoded = new TextEncoder().encode(password);
    let body;
    try {
        if (encoded.length > 256) throw new Error("PDF password must be at most 256 UTF-8 bytes.");
        const prefix = new Uint8Array(2);
        new DataView(prefix.buffer).setUint16(0, encoded.length);
        body = new Blob([prefix, encoded, file], {type:"application/octet-stream"});
    } finally {
        encoded.fill(0);
    }
    const response = await apiRequest("/transactions/statements/preview?format=pdf", {
        method:"POST", rawBody:body, protectedRequest:true, signal
    });
    const data = response?.data;
    if (response?.success && validTransactionPreview(data,"pdf",file.size)) return data;
    if (!response?.success || data?.status !== "PDF_TEXT_READY" || data.format !== "pdf" ||
        data.sizeBytes !== file.size || data.parsingPerformed !== true || data.transactionsImported !== 0 ||
        !Number.isInteger(data.pageCount) || data.pageCount < 1 || data.pageCount > 50 ||
        !Number.isInteger(data.textPageCount) || data.textPageCount < 1 || data.textPageCount > data.pageCount ||
        !Number.isInteger(data.lineCount) || data.lineCount < 1 || data.lineCount > 30000 ||
        !Array.isArray(data.previewLines) || data.previewLines.length !== Math.min(40, data.lineCount) ||
        data.previewLines.some(line => !Number.isInteger(line?.page) || line.page < 1 || line.page > data.pageCount ||
            typeof line.text !== "string" || line.text.length > 500) ||
        typeof data.truncated !== "boolean" || typeof data.complexLayout !== "boolean" ||
        (data.recognitionMessage !== undefined && typeof data.recognitionMessage !== "string")) {
        throw new Error("Unexpected PDF preview response.");
    }
    return data;
}

export async function importStatement(importId, selection, signal) {
    const response=await apiRequest("/transactions/statements/import", {
        method:"POST",protectedRequest:true,signal,timeoutMs:120000,
        payload:{importId,action:selection.action,...(selection.action==="LINK"?{walletId:selection.walletId}:{})}
    });
    if(!response?.success||response.data?.status!=="COMPLETED"||!response.data.summary)
        throw new Error("Unexpected import confirmation. Retry the same import.");
    return response.data;
}
