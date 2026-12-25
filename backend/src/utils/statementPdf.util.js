import { adaptProfiledBankPdf } from "./statementBankProfiles.util.js";
import { adaptBankPdf } from "./statementBankPdf.util.js";
import { adaptCenteredSbi } from "./statementSbiCentered.util.js";
import { adaptSbiPdf } from "./statementSbi.util.js";
import { TextDecoder } from "node:util";
import { inspectStatementBytes, MAX_STATEMENT_BYTES, StatementUploadError } from "./statementUpload.util.js";

export const MAX_PDF_PASSWORD_BYTES = 256;
export const MAX_PDF_REQUEST_BYTES = MAX_STATEMENT_BYTES + 2 + MAX_PDF_PASSWORD_BYTES;
export const PDF_LIMITS = Object.freeze({ pages: 50, items: 30000, chars: 150000, previewLines: 40, previewLineChars: 500 });

export function unpackPdfRequest(bytes) {
    if (!Buffer.isBuffer(bytes) || bytes.length < 3)
        throw new StatementUploadError("Invalid PDF upload envelope.", 400);
    const length = bytes.readUInt16BE(0);
    if (length > MAX_PDF_PASSWORD_BYTES || bytes.length <= 2 + length)
        throw new StatementUploadError("Invalid PDF upload envelope.", 400);
    let password;
    try {
        password = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(2, 2 + length));
    } catch {
        throw new StatementUploadError("Invalid PDF password encoding.", 400);
    }
    const file = bytes.subarray(2 + length);
    inspectStatementBytes(file, "pdf");
    return { file, password };
}

// PDF text items are laid out spatially, not necessarily in reading order.
// This is approximate visual reconstruction, NOT reliable transaction parsing.
export function groupPdfLines(items) {
    const ordered = items.filter(item => item.text.trim()).sort((a,b) => b.y - a.y || a.x - b.x);
    const groups = [];
    for (const item of ordered) {
        const current = groups.at(-1);
        if (current && Math.abs(current.y - item.y) <= 2) current.items.push(item);
        else groups.push({ y: item.y, items: [item] });
    }
    return groups.map(group => ({
        y: group.y,
        items: group.items.sort((a,b) => a.x - b.x),
        text: group.items.map(item => item.text.trim()).filter(Boolean).join(" ")
    }));
}

export async function extractPdfLayout(file, password) {
    inspectStatementBytes(file, "pdf");
    const { getDocument, PasswordResponses } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // Supply bytes, not a URL. Never render the document or execute PDF actions.
    const copy = Uint8Array.from(file);
    let task;
    let pageCount = 0, itemCount = 0, charCount = 0;
    const pages = [];
    try {
        task = getDocument({
            data: copy, password, stopAtErrors: true,
            isEvalSupported: false, useWasm: false, useSystemFonts: false,
            disableFontFace: true, useWorkerFetch: false, verbosity: 0,
            enableXfa: false
        });
        const document = await task.promise;
        pageCount = document.numPages;
        if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > PDF_LIMITS.pages)
            throw new StatementUploadError("PDF must contain between 1 and 50 pages.");
        for (let number = 1; number <= pageCount; number++) {
            const page = await document.getPage(number);
            const items = [];
            let reader;
            try {
                reader = page.streamTextContent().getReader();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    for (const item of value.items) {
                        if (++itemCount > PDF_LIMITS.items)
                            throw new StatementUploadError("PDF exceeds the supported text complexity.");
                        if (typeof item.str !== "string") continue;
                        charCount += item.str.length;
                        if (charCount > PDF_LIMITS.chars)
                            throw new StatementUploadError("PDF exceeds the supported text size.");
                        const text = item.str.replace(/[\x00-\x1f\x7f]/g, " ");
                        if (!text.trim()) continue;
                        const [a,b,c,d,x,y] = item.transform ?? [];
                        if (![a,b,c,d,x,y,item.width,item.height].every(Number.isFinite))
                            throw new StatementUploadError("PDF contains unsupported text positioning.");
                        items.push({ text, x, y, width:item.width, height:item.height,
                            rotated: Math.abs(b) > Math.abs(a) * 0.1 || Math.abs(c) > Math.abs(d) * 0.1,
                            direction: item.dir });
                    }
                }
            } finally {
                if (reader) { try { await reader.cancel(); } catch {} reader.releaseLock(); }
                page.cleanup();
            }
            pages.push({ number, rotation: page.rotate, lines: groupPdfLines(items) });
        }
        if (!pages.some(page => page.lines.length))
            throw new StatementUploadError("No extractable text found. Scanned PDFs require OCR, which is not supported yet.", 422, "PDF_TEXT_NOT_FOUND");
        return { pageCount, pages };
    } catch (error) {
        if (error instanceof StatementUploadError) throw error;
        if (error?.name === "PasswordException") {
            if (error.code === PasswordResponses.NEED_PASSWORD)
                throw new StatementUploadError("This PDF is password protected. Enter its document password.", 422, "PDF_PASSWORD_REQUIRED");
            if (error.code === PasswordResponses.INCORRECT_PASSWORD)
                throw new StatementUploadError("Incorrect PDF password. Please try again.", 422, "PDF_PASSWORD_INCORRECT");
        }
        throw new StatementUploadError("Unable to extract text from this PDF. It may be damaged or unsupported.", 422);
    } finally {
        if (task) { try { await task.destroy(); } catch {} }
        if (copy.byteLength) copy.fill(0);
    }
}

export function summarizePdfLayout(layout, sizeBytes) {
    const previewLines = [];
    let lineCount = 0, textPageCount = 0, truncated = false, complexLayout = false;
    for (const page of layout.pages) {
        if (page.lines.length) textPageCount++;
        if (page.rotation || page.lines.some(line => line.items.some(item => item.rotated || item.direction === "rtl" || item.direction === "ttb"))) complexLayout = true;
        for (const line of page.lines) {
            lineCount++;
            if (previewLines.length < PDF_LIMITS.previewLines) {
                previewLines.push({ page: page.number, text: line.text.slice(0, PDF_LIMITS.previewLineChars) });
                if (line.text.length > PDF_LIMITS.previewLineChars) truncated = true;
            } else truncated = true;
        }
    }
    return { format:"pdf", sizeBytes, status:"PDF_TEXT_READY", parsingPerformed:true,
        transactionsImported:0, pageCount:layout.pageCount, textPageCount, lineCount,
        previewLines, truncated, complexLayout };
}

export async function createPdfPreview(bytes, options = {}) {
    const { file, password } = unpackPdfRequest(bytes);
    const layout = await extractPdfLayout(file, password);
    const raw = summarizePdfLayout(layout, file.length);
    try {
        const result = adaptCenteredSbi(layout, options) ?? adaptSbiPdf(layout,options) ?? adaptProfiledBankPdf(layout,options) ?? adaptBankPdf(layout,options);
        if (result) return { format:"pdf",sizeBytes:file.length,status:"PREVIEW_READY",
            parsingPerformed:true,transactionsImported:0,...result };
        return {...raw,recognitionMessage:"No supported bank layout matched. Text preview only; no transaction rows recognized."};
    } catch (error) {
        if (!(error instanceof StatementUploadError)) throw error;
        // Fail closed: do not offer partial transaction candidates if layout
        // is ambiguous. Retain text preview for troubleshooting.
        return {...raw,recognitionMessage:"Bank layout was detected but could not be safely interpreted. Text preview only."};
    }
}
