import { StatementUploadError } from "./statementUpload.util.js";
import { MAX_ROWS, MAX_COLUMNS, MAX_CELL_CHARS } from "./statementRows.util.js";
import { posix } from "node:path";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const DOCREL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKGREL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CONTENT = "http://schemas.openxmlformats.org/package/2006/content-types";
const MAX_PART_BYTES = 6 * 1024 * 1024;
const MAX_READ_BYTES = 12 * 1024 * 1024;
const fail = message => { throw new StatementUploadError(message, 422); };
const bad = () => fail("Unsupported or malformed XLSX workbook.");
const attr = (node, key) => node.attributes[key]?.value;
const pathOf = stack => stack.map(n => n.local).join("/");

// Only selected XML parts are inflated; no file system extraction.
// Validate actual stream lengths in addition to the 7.1 directory checks.
async function readParts(bytes) {
    const module = await import("yauzl");
    const yauzl = module.default ?? module;
    return new Promise((resolve, reject) => {
        yauzl.fromBuffer(bytes, {lazyEntries:true, validateEntrySizes:true, strictFileNames:true}, (err, zip) => {
            if (err) return reject(new StatementUploadError("Invalid XLSX archive."));
            const parts = new Map(), seen = new Set();
            let total = 0, ended = false, currentStream;
            function abort(error) {
                if (ended) return;
                ended = true;
                currentStream?.destroy();
                zip.close();
                reject(error instanceof StatementUploadError ? error : new StatementUploadError("Invalid XLSX archive."));
            }
            zip.on("error", abort);
            zip.on("end", () => {
                if (ended) return;
                ended = true; zip.close(); resolve(parts);
            });
            zip.on("entry", entry => {
                void (async () => {
                    const name = entry.fileName;
                    if (seen.has(name) || /^xl\/externalLinks\//i.test(name)) bad();
                    seen.add(name);
                    if (!["[Content_Types].xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml"].includes(name) &&
                        !/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
                        if (!ended) zip.readEntry();
                        return;
                    }
                    if (entry.uncompressedSize > MAX_PART_BYTES || total + entry.uncompressedSize > MAX_READ_BYTES) fail("XLSX XML size limit exceeded.");
                    const stream = await new Promise((ok, no) => zip.openReadStream(entry, (e,s) => e ? no(e) : ok(s)));
                    if (ended) { stream.destroy(); return; }
                    currentStream = stream;
                    const chunks = [];
                    let size = 0;
                    for await (const chunk of stream) {
                        size += chunk.length; total += chunk.length;
                        if (size > MAX_PART_BYTES || total > MAX_READ_BYTES) fail("XLSX expanded XML size limit exceeded.");
                        chunks.push(chunk);
                    }
                    currentStream = undefined;
                    if (size !== entry.uncompressedSize) bad();
                    parts.set(name, Buffer.concat(chunks, size));
                    if (!ended) zip.readEntry();
                })().catch(abort);
            });
            zip.readEntry();
        });
    });
}

function walkXml(SaxesParser, bytes, root, namespace, handlers = {}) {
    if (!bytes) bad();
    let xml;
    try { xml = new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { fail("XLSX XML must use UTF-8."); }
    const parser = new SaxesParser({xmlns:true});
    const stack = [];
    let count = 0;
    parser.on("doctype", () => fail("XML DTDs are not supported."));
    parser.on("error", bad);
    parser.on("opentag", node => {
        stack.push(node);
        if (++count > 150000 || stack.length > 48) fail("XLSX XML structure limit exceeded.");
        if (stack.length === 1 && (node.local !== root || node.uri !== namespace)) bad();
        handlers.open?.(node, stack, pathOf(stack));
    });
    parser.on("text", value => handlers.text?.(value, stack, pathOf(stack)));
    parser.on("cdata", value => handlers.text?.(value, stack, pathOf(stack)));
    parser.on("closetag", node => { handlers.close?.(node, stack, pathOf(stack)); stack.pop(); });
    parser.write(xml).close();
}

function workbookInfo(SaxesParser, parts) {
    // Reject macro-enabled workbook content type, even if extension renamed.
    let normal = false;
    walkXml(SaxesParser, parts.get("[Content_Types].xml"), "Types", CONTENT, {
        open(node, stack, path) {
            if (node.uri === CONTENT && path === "Types/Override" && attr(node,"PartName") === "/xl/workbook.xml") {
                if (attr(node,"ContentType") !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml") bad();
                normal = true;
            }
        }
    });
    if (!normal) bad();
    const sheets = [];
    let date1904 = false;
    walkXml(SaxesParser, parts.get("xl/workbook.xml"), "workbook", MAIN, {
        open(node, stack, path) {
            if (node.uri !== MAIN) return;
            if (path === "workbook/workbookPr") date1904 = ["1","true"].includes(attr(node,"date1904"));
            if (path === "workbook/sheets/sheet") {
                const id = Object.values(node.attributes).find(a => a.uri === DOCREL && a.local === "id")?.value;
                const state = attr(node,"state");
                if (!id || (state && state !== "visible")) fail("Hidden worksheets are not supported.");
                sheets.push(id);
            }
        }
    });
    if (sheets.length !== 1) fail("Use a workbook with exactly one visible worksheet.");
    let sheetPath;
    walkXml(SaxesParser, parts.get("xl/_rels/workbook.xml.rels"), "Relationships", PKGREL, {
        open(node, stack, path) {
            if (node.uri !== PKGREL || path !== "Relationships/Relationship") return;
            if (attr(node,"TargetMode") === "External") fail("External workbook relationships are not supported.");
            if (attr(node,"Id") !== sheets[0]) return;
            if (sheetPath || attr(node,"Type") !== DOCREL + "/worksheet") bad();
            const target = attr(node,"Target");
            if (!target || target.includes("\\") || target.includes(":") || target.split("/").includes("..")) bad();
            sheetPath = target.startsWith("/") ? target.slice(1) : posix.join("xl",target);
            if (!/^xl\/worksheets\/[^/]+\.xml$/.test(sheetPath)) bad();
        }
    });
    if (!sheetPath || !parts.has(sheetPath)) bad();
    return { sheetPath, date1904 };
}

function sharedStrings(SaxesParser, bytes) {
    if (!bytes) return [];
    const strings = [];
    let current = null;
    walkXml(SaxesParser, bytes, "sst", MAIN, {
        open(node, stack, path) {
            if (node.uri === MAIN && path === "sst/si") current = "";
        },
        text(value, stack, path) {
            if (current !== null && stack.at(-1)?.uri === MAIN &&
                (path === "sst/si/t" || path === "sst/si/r/t")) {
                current += value;
                if (current.length > MAX_CELL_CHARS) fail("Shared string too long.");
            }
        },
        close(node, stack, path) {
            if (node.uri === MAIN && path === "sst/si") {
                strings.push(current); current = null;
                if (strings.length > (MAX_ROWS + 31) * MAX_COLUMNS) fail("Too many shared strings.");
            }
        }
    });
    return strings;
}

function worksheet(SaxesParser, bytes, shared) {
    const table = [];
    let row, cell, lastRow = 0;
    const cellPath = "worksheet/sheetData/row/c";
    walkXml(SaxesParser, bytes, "worksheet", MAIN, {
        open(node, stack, path) {
            if (node.uri !== MAIN) return;
            if (node.local === "f") fail("Formula cells are not supported. Export values only.");
            if (node.local === "mergeCell") fail("Merged cells are not supported in the generic statement table.");
            if (path === "worksheet/sheetData/row") {
                if (["1","true"].includes(attr(node,"hidden"))) fail("Hidden rows are not supported.");
                const raw = attr(node,"r");
                if (!/^\d{1,7}$/.test(raw ?? "")) bad();
                const rowNumber = Number(raw);
                if (rowNumber <= lastRow || rowNumber > 1048576) bad();
                lastRow = rowNumber;
                row = {rowNumber, cells:[]};
            }
            if (path === cellPath) {
                if (!row) bad();
                const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(attr(node,"r") ?? "");
                if (!match || Number(match[2]) !== row.rowNumber) bad();
                let column = 0;
                for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
                if (column > MAX_COLUMNS || column <= row.cells.length) fail("Invalid or too many worksheet columns.");
                const type = attr(node,"t") ?? "n";
                if (!["n","s","inlineStr","str","d"].includes(type)) fail("Unsupported workbook cell type.");
                cell = {column, type, value:""};
            }
        },
        text(value, stack, path) {
            if (!cell || stack.at(-1)?.uri !== MAIN) return;
            if (path === cellPath + "/v" || path === cellPath + "/is/t" || path === cellPath + "/is/r/t") {
                cell.value += value;
                if (cell.value.length > MAX_CELL_CHARS) fail("Worksheet cell exceeds 1,024 characters.");
            }
        },
        close(node, stack, path) {
            if (node.uri !== MAIN) return;
            if (path === cellPath) {
                if (!cell || !row) bad();
                let value = cell.value;
                if (cell.type === "s") {
                    if (!/^\d{1,7}$/.test(value) || Number(value) >= shared.length) bad();
                    value = shared[Number(value)];
                } else if (cell.type === "n" && value !== "") value = {kind:"number",value};
                // type d is an explicit date string. Generic mapping accepts date only.
                while (row.cells.length < cell.column - 1) row.cells.push("");
                row.cells.push(value); cell = undefined;
            }
            if (path === "worksheet/sheetData/row") {
                if (!row) bad();
                if (row.cells.some(v => typeof v === "object" || v.trim())) {
                    if (table.length >= MAX_ROWS + 31) fail("Statement exceeds 2,000 transaction rows.");
                    table.push(row);
                }
                row = undefined;
            }
        }
    });
    return table;
}

export async function parseXlsxTable(bytes) {
    const parts = await readParts(bytes);
    try {
        const { SaxesParser } = await import("saxes");
        const { sheetPath, date1904 } = workbookInfo(SaxesParser, parts);
        const shared = sharedStrings(SaxesParser, parts.get("xl/sharedStrings.xml"));
        return { table: worksheet(SaxesParser, parts.get(sheetPath), shared), date1904 };
    } finally {
        for (const part of parts.values()) part.fill(0);
        parts.clear();
    }
}
