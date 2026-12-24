import { inspectStatementBytes, StatementUploadError } from "../utils/statementUpload.util.js";
import { parseCsvTable, normalizeStatementTable } from "../utils/statementRows.util.js";

export async function createStatementPreview(bytes, format, options = {}) {
    if (!["csv","xlsx"].includes(format)) throw new StatementUploadError("CSV and XLSX preview supported. PDF parsing comes next.", 415);
    const metadata = inspectStatementBytes(bytes, format);
    let table, date1904 = false;
    if (format === "csv") table = parseCsvTable(bytes);
    else {
        const { parseXlsxTable } = await import("../utils/statementXlsx.util.js");
        ({table, date1904} = await parseXlsxTable(bytes));
    }
    const data = normalizeStatementTable(table, {...options, date1904});
    return { ...metadata, status: "PREVIEW_READY", parsingPerformed: true, transactionsImported: 0,
        adapter: "GENERIC_INR_V1", ...data };
}
