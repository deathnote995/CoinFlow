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


export async function previewStatement(file, signal) {
    const format = validateStatementFile(file);
    if (format === "pdf") throw new Error("PDF parsing will be available in milestone 7.3.");
    const response = await apiRequest(`/transactions/statements/preview?format=${format}`, {
        method: "POST", rawBody: file, protectedRequest: true, signal
    });
    const data = response?.data;
    if (!response?.success || data?.status !== "PREVIEW_READY" || data.format !== format ||
        data.sizeBytes !== file.size || data.parsingPerformed !== true || data.transactionsImported !== 0 ||
        !Number.isInteger(data.rowCount) || data.rowCount < 1 || data.rowCount > 2000 ||
        !Number.isInteger(data.validRowCount) || !Number.isInteger(data.invalidRowCount) ||
        data.validRowCount < 0 || data.invalidRowCount < 0 ||
        data.validRowCount + data.invalidRowCount !== data.rowCount ||
        !Array.isArray(data.previewRows) || data.previewRows.length > 25 ||
        !Array.isArray(data.errors) || data.errors.length > 25 ||
        typeof data.debitTotalPaise !== "string" || typeof data.creditTotalPaise !== "string" ||
        !/^\d+$/.test(data.debitTotalPaise) || !/^\d+$/.test(data.creditTotalPaise)) {
        throw new Error("Unexpected statement preview response.");
    }
    return data;
}
