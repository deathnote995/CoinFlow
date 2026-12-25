import { inspectStatementBytes, StatementUploadError } from "../utils/statementUpload.util.js";
import { adaptSbiTable, findSbiHeader } from "../utils/statementSbi.util.js";
import { adaptBankTable, findBankTableHeader } from "../utils/statementBankTable.util.js";
import { parseCsvTable, normalizeStatementTable } from "../utils/statementRows.util.js";

export async function createStatementPreview(bytes, format, options = {}) {
    if (format === "pdf") {
        const {createPdfPreview} = await import("../utils/statementPdf.util.js");
        return createPdfPreview(bytes,options);
    }
    if (!["csv","xlsx"].includes(format)) throw new StatementUploadError("Choose a CSV, XLSX or PDF statement.", 415);
    const metadata = inspectStatementBytes(bytes, format);
    let table, date1904 = false;
    if (format === "csv") table = parseCsvTable(bytes,{recognizesBankHeader: rows=>findSbiHeader(rows)>=0||findBankTableHeader(rows)>=0});
    else {
        const { parseXlsxTable } = await import("../utils/statementXlsx.util.js");
        ({table, date1904} = await parseXlsxTable(bytes));
    }
    const data = adaptSbiTable(table,{...options,date1904}) ?? adaptBankTable(table,{...options,date1904}) ?? {adapter:"GENERIC_INR_V1", bankHint:null, accountLast4:null, ...normalizeStatementTable(table, {...options, date1904})};
    return { ...metadata, status: "PREVIEW_READY", parsingPerformed: true, transactionsImported: 0,
        ...data };
}
