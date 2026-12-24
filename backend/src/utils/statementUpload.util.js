import { TextDecoder } from "node:util";

export const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 1024;
export const MAX_DECLARED_EXPANDED_BYTES = 40 * 1024 * 1024;
export const FORMATS = Object.freeze(["csv", "xlsx", "pdf"]);

export class StatementUploadError extends Error {
    constructor(message, statusCode = 422, code) {
        super(message);
        this.name = "StatementUploadError";
        this.statusCode = statusCode;
        if (code) this.code = code;
    }
}
const fail = (message, statusCode) => { throw new StatementUploadError(message, statusCode); };
const utf8 = () => new TextDecoder("utf-8", { fatal: true });

// Inspect the ZIP central directory without inflating or extracting any files.
// These inexpensive checks are not full XLSX validation or malware detection.
function inspectWorkbookContainer(bytes) {
    const bad = () => fail("Invalid or unsupported XLSX container.");
    if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) bad();
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
        if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) bad();
    const count = bytes.readUInt16LE(eocd + 10);
    const size = bytes.readUInt32LE(eocd + 12);
    const offset = bytes.readUInt32LE(eocd + 16);
    if (bytes.readUInt16LE(eocd + 4) !== 0 || bytes.readUInt16LE(eocd + 6) !== 0 ||
        bytes.readUInt16LE(eocd + 8) !== count || count < 1 || count > MAX_ZIP_ENTRIES ||
        offset + size !== eocd || size < 46) bad();

    let position = offset;
    let declaredExpanded = 0;
    const names = new Set();
    for (let i = 0; i < count; i++) {
        if (position + 46 > eocd || bytes.readUInt32LE(position) !== 0x02014b50) bad();
        const flags = bytes.readUInt16LE(position + 8);
        const method = bytes.readUInt16LE(position + 10);
        const compressed = bytes.readUInt32LE(position + 20);
        const uncompressed = bytes.readUInt32LE(position + 24);
        const nameLength = bytes.readUInt16LE(position + 28);
        const extraLength = bytes.readUInt16LE(position + 30);
        const commentLength = bytes.readUInt16LE(position + 32);
        const disk = bytes.readUInt16LE(position + 34);
        const localOffset = bytes.readUInt32LE(position + 42);
        const next = position + 46 + nameLength + extraLength + commentLength;
        if (next > eocd || !nameLength || nameLength > 512 || disk !== 0 ||
            (flags & 0x2041) || ![0, 8].includes(method) ||
            localOffset + 30 > offset || bytes.readUInt32LE(localOffset) !== 0x04034b50 ||
            compressed > offset - localOffset - 30) bad();
        let name;
        try { name = utf8().decode(bytes.subarray(position + 46, position + 46 + nameLength)); }
        catch { bad(); }
        if (name.startsWith("/") || name.includes("\\") || name.includes(":") ||
            /[\x00-\x1f\x7f]/.test(name) || name.split("/").some(part => part === ".." || part === ".") ||
            names.has(name)) bad();
        // Reject macro-bearing or embedded executable/container components.
        if (/vbaProject|(^|\/)embeddings\/|(^|\/)activeX\/|\.xlsm$/i.test(name)) bad();
        names.add(name);
        declaredExpanded += uncompressed;
        if (declaredExpanded > MAX_DECLARED_EXPANDED_BYTES) fail("XLSX declared expanded size exceeds the supported limit.");
        position = next;
    }
    if (position !== eocd || !names.has("[Content_Types].xml") || !names.has("xl/workbook.xml") ||
        ![...names].some(name => /^xl\/worksheets\/[^/]+\.xml$/i.test(name))) bad();
}

export function inspectStatementBytes(bytes, format) {
    if (!FORMATS.includes(format)) fail("Choose a CSV, XLSX or PDF statement.", 415);
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) fail("The statement is empty or missing.", 400);
    if (bytes.length > MAX_STATEMENT_BYTES) fail("Statement exceeds the 5 MiB upload limit.", 413);

    if (format === "pdf") {
        // A header is only a format hint. Do not render, execute or decrypt.
        if (!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\n|\r)/.test(bytes.subarray(0, 16).toString("latin1"))) {
            fail("The selected file does not have a supported PDF header.");
        }
    } else if (format === "xlsx") {
        inspectWorkbookContainer(bytes);
    } else {
        let text;
        try { text = utf8().decode(bytes); }
        catch { fail("Only UTF-8 CSV files are supported at this stage."); }
        if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ||
            !/[,;\t]/.test(text) || !/[\r\n]/.test(text)) {
            fail("The selected file does not resemble a supported CSV statement.");
        }
        // Prevent obvious non-CSV text containers from passing this basic check.
        if (/^\s*(?:%PDF-|<!doctype\s+html|<html\b|<\?xml|[\[{])/i.test(text)) {
            fail("The selected file does not resemble a supported CSV statement.");
        }
    }
    return {
        format,
        sizeBytes: bytes.length,
        status: "FORMAT_CHECK_PASSED",
        parsingPerformed: false,
        transactionsImported: 0
    };
}

// Process-local guard. Fixed memory bound; no timers retained per owner.
// Start limits count requests even when the contents later fail validation.
export function createUploadGate({ maxActive = 2, cooldownMs = 3000, maxTracked = 1000, now = Date.now } = {}) {
    const active = new Set();
    const recent = new Map();
    return {
        acquire(owner) {
            const tick = now();
            for (const [key, until] of recent) if (until <= tick && !active.has(key)) recent.delete(key);
            if (active.has(owner)) return { ok: false, status: 429, retryAfter: 3 };
            const until = recent.get(owner);
            if (until > tick) return { ok: false, status: 429, retryAfter: Math.max(1, Math.ceil((until - tick) / 1000)) };
            if (active.size >= maxActive || (!recent.has(owner) && recent.size >= maxTracked)) {
                return { ok: false, status: 503, retryAfter: 3 };
            }
            active.add(owner);
            recent.set(owner, tick + cooldownMs);
            let released = false;
            return { ok: true, release() {
                if (!released) { released = true; active.delete(owner); }
            } };
        }
    };
}

export function validateUploadHeaders({ contentType, contentEncoding, contentLength, format, maxBytes = MAX_STATEMENT_BYTES }) {
    if (!FORMATS.includes(format)) fail("Choose a CSV, XLSX or PDF statement.", 415);
    if (typeof contentType !== "string" || contentType.trim().toLowerCase() !== "application/octet-stream") {
        fail("Send the statement as application/octet-stream.", 415);
    }
    if (contentEncoding !== undefined && String(contentEncoding).toLowerCase() !== "identity") {
        fail("Compressed HTTP request bodies are not supported.", 415);
    }
    if (contentLength !== undefined) {
        if (typeof contentLength !== "string" || !/^\d+$/.test(contentLength)) fail("Invalid Content-Length.", 400);
        const size = Number(contentLength);
        if (size === 0) fail("The statement is empty.", 400);
        if (!Number.isSafeInteger(size) || size > maxBytes) fail("Statement exceeds the 5 MiB upload limit.", 413);
    }
}
