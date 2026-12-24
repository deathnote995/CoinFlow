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
