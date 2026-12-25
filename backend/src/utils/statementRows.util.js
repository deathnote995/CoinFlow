import { StatementUploadError } from "./statementUpload.util.js";
import { rupeesToPaise } from "./money.util.js";

export const MAX_ROWS = 2000;
export const MAX_COLUMNS = 32;
export const MAX_CELL_CHARS = 1024;
export const PREVIEW_ROWS = 25;
export const MAX_ERRORS = 25;
const fail = message => { throw new StatementUploadError(message, 422); };

function readDelimited(text, delimiter, maxRows = MAX_ROWS + 1) {
    const rows = [];
    let row = [], cell = "", quoted = false, closed = false;
    let line = 1, startLine = 1;
    const add = () => {
        if (row.length >= MAX_COLUMNS) fail("Too many statement columns (maximum 32).");
        row.push(cell); cell = ""; closed = false;
    };
    const emit = () => {
        add();
        if (row.some(v => v.trim() !== "")) {
            if (rows.length >= maxRows) fail("Statement exceeds 2,000 transaction rows.");
            rows.push({ rowNumber: startLine, cells: row });
        }
        row = [];
    };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (ch === '"') { quoted = false; closed = true; }
            else { cell += ch; if (ch === "\n" || (ch === "\r" && text[i+1] !== "\n")) line++; }
        } else if (ch === delimiter) {
            add();
        } else if (ch === "\r" || ch === "\n") {
            emit();
            if (ch === "\r" && text[i+1] === "\n") i++;
            startLine = ++line;
        } else if (ch === '"' && cell === "" && !closed) quoted = true;
        else {
            if (closed || ch === '"') fail("Malformed CSV quoting.");
            cell += ch;
        }
        if (cell.length > MAX_CELL_CHARS) fail("A statement cell exceeds 1,024 characters.");
    }
    if (quoted) fail("Unclosed CSV quoted field.");
    if (row.length || cell || closed) emit();
    return rows;
}

const aliases = {
    date: ["date", "transaction date", "txn date", "tran date", "transaction date (dd/mm/yyyy)", "posting date"],
    description: ["description", "narration", "particulars", "transaction description", "transaction particulars", "remarks", "transaction remarks", "narration / particulars"],
    debit: ["debit", "debit amount", "withdrawal", "withdrawal amount", "withdrawals", "withdrawal amt", "debit amt", "debit (inr)", "withdrawal (inr)", "withdrawal amt (inr)"],
    credit: ["credit", "credit amount", "deposit", "deposit amount", "deposits", "deposit amt", "credit amt", "credit (inr)", "deposit (inr)", "deposit amt (inr)"],
    amount: ["amount", "transaction amount"],
    direction: ["direction", "dr/cr", "debit/credit"],
    balance: ["balance", "running balance", "closing balance", "balance (inr)", "running balance (inr)"],
    reference: ["reference", "reference id", "transaction reference", "ref no", "ref no.", "cheque no", "cheque no.", "chq no", "chq no.", "cheque/reference no", "ref/cheque no", "chq/ref no"],
    currency: ["currency", "currency code"]
};
const text = value => typeof value === "string" ? value : value?.value ?? "";
const norm = value => text(value).trim().toLowerCase().replace(/\s+/g, " ");
export function headerMap(header) {
    const map = {};
    for (let i = 0; i < header.length; i++) {
        const field = Object.keys(aliases).find(key => aliases[key].includes(norm(header[i])));
        if (!field) continue;
        if (map[field] !== undefined) fail("Ambiguous or duplicate statement header.");
        map[field] = i;
    }
    const pair = map.debit !== undefined && map.credit !== undefined;
    const signed = map.amount !== undefined && map.direction !== undefined;
    if (map.date === undefined || map.description === undefined ||
        (pair === signed) ||
        (pair && (map.amount !== undefined || map.direction !== undefined)) ||
        (signed && (map.debit !== undefined || map.credit !== undefined))) {
        fail("Unsupported header. Use Date, Description, Debit and Credit, or Date, Description, Amount and Direction.");
    }
    return { map, pair };
}

export function parseCsvTable(bytes, {recognizesBankHeader} = {}) {
    let content;
    try { content = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { fail("CSV must use UTF-8 encoding."); }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(content)) fail("Unsupported CSV control characters.");
    // Candidate delimiters are confirmed using the expected header, never by
    // guessing from numbers/description contents.
    const candidates = [];
    for (const delimiter of [",", ";", "\t"]) {
        try {
            const rows = readDelimited(content, delimiter, MAX_ROWS + 1 + (recognizesBankHeader ? 30 : 0));
            if (!rows.length) continue;
            if (!recognizesBankHeader?.(rows)) headerMap(rows[0].cells);
            candidates.push(rows);
        } catch (error) {
            if (!(error instanceof StatementUploadError)) throw error;
        }
    }
    if (candidates.length !== 1) fail("Unable to read a unique supported CSV header or rows. Check delimiter, quoting and row/column limits.");
    return candidates[0];
}

function validDate(value, date1904, today) {
    let v = text(value).trim();
    if (value?.kind === "number") {
        if (!/^\d{1,7}$/.test(v)) fail("Unsupported Excel date serial (date-only integer required).");
        const serial = Number(v);
        if ((!date1904 && serial < 61) || (date1904 && serial < 0)) fail("Unsupported Excel date serial.");
        const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
        const date = new Date(epoch + serial * 86400000);
        if (!Number.isFinite(date.getTime())) fail("Invalid Excel date.");
        v = date.toISOString().slice(0, 10);
    } else if (/^\d{2}([/-])\d{2}\1\d{4}$/.test(v)) {
        const [d, m, y] = v.split(/[/-]/);
        v = y + "-" + m + "-" + d;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) fail("Use YYYY-MM-DD or Indian DD/MM/YYYY (date only).");
    const date = new Date(v + "T00:00:00.000Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== v || v < "1900-01-01" || v > today) {
        fail("Invalid or future transaction date.");
    }
    return v;
}

function money(value, { optional = false, allowNegative = false } = {}) {
    let v = text(value).trim();
    if (v === "" && optional) return null;
    // Exact decimal strings. Accept optional INR symbol and well-formed Indian
    // or western grouping. No floating-point arithmetic or scientific notation.
    v = v.replace(/^₹\s*/, "");
    if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(v) || v.length > 32) {
        fail("Invalid INR amount (maximum two decimal places).");
    }
    let result;
    try { result = rupeesToPaise(v.replaceAll(",", "")); }
    catch { fail("Amount exceeds supported range."); }
    if (!allowNegative && result < 0) fail("Negative debit/credit amounts are not supported.");
    return result;
}

export function normalizeStatementTable(table, { date1904 = false, now = Date.now(), includeImportData = false } = {}) {
    if (!Array.isArray(table) || table.length < 2 || table.length > MAX_ROWS + 1) fail("Expected a header and 1–2,000 transaction rows.");
    const { map, pair } = headerMap(table[0].cells);
    const today = new Date(now + 330 * 60000).toISOString().slice(0,10);
    const rows = [], errors = [];
    let invalidRowCount = 0;
    let debitTotal = 0n, creditTotal = 0n;
    for (const record of table.slice(1)) {
        try {
            const { cells, rowNumber } = record;
            if (cells.length > table[0].cells.length) fail("More cells than header columns.");
            const at = field => map[field] === undefined ? "" : (cells[map[field]] ?? "");
            const currency = text(at("currency")).trim().toUpperCase();
            if (currency && currency !== "INR") fail("Only INR statements are supported.");
            const date = validDate(at("date"), date1904, today);
            const description = text(at("description")).trim();
            if (!description || description.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description)) fail("Missing or unsupported description (max 500 characters).");
            let direction, amountPaise;
            if (pair) {
                const debit = money(at("debit"), { optional: true }) ?? 0;
                const credit = money(at("credit"), { optional: true }) ?? 0;
                if ((debit > 0) === (credit > 0)) fail("Exactly one positive debit or credit is required.");
                direction = debit > 0 ? "DEBIT" : "CREDIT";
                amountPaise = debit || credit;
            } else {
                const d = text(at("direction")).trim().toUpperCase();
                direction = ["DEBIT","DR","D"].includes(d) ? "DEBIT" : ["CREDIT","CR","C"].includes(d) ? "CREDIT" : null;
                amountPaise = money(at("amount"));
                if (!direction || amountPaise <= 0) fail("Positive amount and explicit debit/credit direction required.");
            }
            const balancePaise = money(at("balance"), { optional: true, allowNegative: true });
            const referenceId = text(at("reference")).trim() || null;
            if (referenceId && referenceId.length > 256) fail("Reference exceeds 256 characters.");
            const parsed = { rowNumber, date, datePrecision:"DATE", description, direction, amountPaise,
                type:"unclassified", balancePaise, referenceId };
            rows.push(parsed);
            if (direction === "DEBIT") debitTotal += BigInt(amountPaise);
            else creditTotal += BigInt(amountPaise);
        } catch (error) {
            if (!(error instanceof StatementUploadError)) throw error;
            invalidRowCount++;
            if (errors.length < MAX_ERRORS) errors.push({ rowNumber: record.rowNumber, message: error.message });
        }
    }
    return {
        rowCount: table.length - 1, validRowCount: rows.length, invalidRowCount,
        previewRows: rows.slice(0, PREVIEW_ROWS), errors,
        ...(includeImportData ? { importRows: rows } : {}),
        previewTruncated: rows.length > PREVIEW_ROWS, errorsTruncated: invalidRowCount > MAX_ERRORS,
        // Strings protect aggregate precision even if many rows sum past safe Number.
        debitTotalPaise: debitTotal.toString(), creditTotalPaise: creditTotal.toString()
    };
}
