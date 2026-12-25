// Initial SBI-style layout adapter. Header recognition is a format hint,
// not verification of the bank, account owner, currency or transaction data.
import { normalizeStatementTable, MAX_ROWS, MAX_CELL_CHARS } from "./statementRows.util.js";
import { StatementUploadError } from "./statementUpload.util.js";

export const SBI_ADAPTER = "SBI_STYLE_V1";
const HEADER = ["Txn Date","Value Date","Description","Ref No./Cheque No.","Debit","Credit","Balance"];
const CANONICAL = ["Date","Description","Reference ID","Debit","Credit","Balance"];
const key = value => String(value?.value ?? value ?? "").trim().toLowerCase().replace(/[\s.]/g,"");
const value = cell => String(cell?.value ?? cell ?? "").trim();
const fail = message => { throw new StatementUploadError(message,422,"SBI_LAYOUT_UNSUPPORTED"); };
const exactHeader = cells => cells.length === HEADER.length && cells.every((cell,i)=>key(cell)===key(HEADER[i]));
const brand = line => /^(?:state bank of india|sbi)(?:\s*[-–:]\s*(?:account statement|synthetic statement))?$/i.test(line.trim());

export function findSbiHeader(table) {
    // Exact seven-column header; allow a bounded bank-export preamble.
    const index = table.slice(0,31).findIndex(row=>exactHeader(row.cells));
    if (index < 0) return -1;
    // A nonempty preamble must identify the brand, not an arbitrary title.
    if (index > 0 && !table.slice(0,index).some(row=>brand(row.cells.map(value).filter(Boolean).join(" ")))) return -1;
    return index;
}

function metadata(lines, options = {}) {
    const accounts = new Set();
    let bankHint = null;
    for (const line of lines) {
        if (brand(line)) bankHint = "SBI";
        const account = /^account\s*(?:number|no\.?)\s*[:=]?\s*(\d{6,20}|[xX*•]{2,}\d{4})$/i.exec(line.trim());
        if (account) accounts.add(account[1]);
        // Unrecognized account identifiers cannot be used to match a wallet.
        else if (/^account\s*(?:number|no\.?)\b/i.test(line.trim())) fail("Unsupported account identifier in statement.");
        if (/^currency\b/i.test(line.trim()) && !/^currency\s*[:=]?\s*INR$/i.test(line.trim())) fail("Only INR statements are supported.");
    }
    if (accounts.size > 1) fail("Multiple or inconsistent account identifiers detected.");
    const accountLast4 = accounts.size ? [...accounts][0].slice(-4) : null;
    return {bankHint,accountLast4, ...(options.includeImportData ? {stableAccountId: [...accounts].find(a=>/^\d{8,20}$/.test(a)) ?? null} : {})};
}

const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
function bankDate(cell) {
    if (cell?.kind === "number") return cell; // Existing Excel serial validation.
    const raw=value(cell);
    const match=/^(\d{1,2})[ -]([A-Za-z]{3})[ -](\d{4})$/.exec(raw);
    if (!match) return raw;
    const month=months.indexOf(match[2].toLowerCase());
    if (month < 0) return raw;
    return match[3]+"-"+String(month+1).padStart(2,"0")+"-"+match[1].padStart(2,"0");
}
const blankMoney = cell => /^(?:-|—)$/.test(value(cell)) ? "" : cell;
function normalizeRows(rows, options) {
    const canonical = [{rowNumber:0,cells:CANONICAL}];
    for (const row of rows) {
        const cells=row.cells;
        if (cells.length > HEADER.length) fail("A statement row contains extra columns.");
        const [date, , description, reference, debit, credit, balance] = cells;
        // Value date is deliberately not substituted for the transaction date.
        const values=[bankDate(date),description,reference,blankMoney(debit),blankMoney(credit),balance];
        if (values.some(cell=>value(cell).length>MAX_CELL_CHARS)) fail("Statement cell exceeds supported length.");
        canonical.push({rowNumber:row.rowNumber,cells:values});
    }
    return normalizeStatementTable(canonical,options);
}

export function adaptSbiTable(table, options={}) {
    const index=findSbiHeader(table);
    if (index<0) return null;
    const before=table.slice(0,index);
    if(before.some(row=>dateLike(value(row.cells[0])) || row.cells.filter(cell=>value(cell)).length>2))
        fail("Unexpected table content before the recognized header.");
    const meta=metadata(before.map(row=>row.cells.map(value).filter(Boolean).join(" ")), options);
    const rows=table.slice(index+1);
    // Another header or unexpected metadata within a data table is not an
    // importable statement. Do not silently drop such content.
    if (rows.some(row=>exactHeader(row.cells) || /^(?:account\s*(?:number|no\.?)|currency)\b/i.test(value(row.cells[0]))))
        fail("Repeated table header or multiple account sections in spreadsheet.");
    return {adapter:SBI_ADAPTER,...meta,...normalizeRows(rows,options)};
}

// Map explicit header labels to X anchors. Allow fragmented PDF text items
// within a label, but never split an item spanning multiple columns.
function headerAnchors(line) {
    const items=line.items;
    let cursor=0;
    const anchors=[];
    for (const label of HEADER) {
        let accumulated="";
        const first=items[cursor];
        if (!first) return null;
        anchors.push(first.x);
        while(cursor<items.length) {
            accumulated+=key(items[cursor++].text);
            if (accumulated===key(label)) break;
            if (!key(label).startsWith(accumulated)) return null;
        }
        if (accumulated!==key(label)) return null;
    }
    if (cursor!==items.length || anchors.some((x,i)=>!Number.isFinite(x)||(i>0 && x-anchors[i-1]<12))) return null;
    return anchors;
}
function toColumns(line, anchors) {
    const cells=Array(HEADER.length).fill("");
    for (const item of line.items) {
        // Strict initial layout: left-aligned text, with 2pt tolerance.
        if (item.rotated || ["rtl","ttb"].includes(item.direction) ||
            !Number.isFinite(item.x)||!Number.isFinite(item.width)||item.width<0 || item.x<anchors[0]-2)
            fail("Unsupported PDF text orientation or position.");
        let column=0;
        while (column+1<anchors.length && item.x>=anchors[column+1]-2) column++;
        if (column+1<anchors.length && item.x+item.width>anchors[column+1]+2)
            fail("PDF text overlaps multiple columns.");
        // A numeric/date field must start at its own header anchor. Merely
        // falling inside a wide column is not enough: a right-aligned value
        // could otherwise be assigned to the wrong debit/credit column.
        if (!cells[column] && [0,1,4,5,6].includes(column) && Math.abs(item.x-anchors[column])>2)
            fail("PDF date or amount is not aligned to the supported column anchor.");
        cells[column]+=(cells[column]?" ":"")+item.text.trim();
    }
    return cells;
}
function dateLike(text) {
    return /^\d{4}-\d{2}-\d{2}$|^\d{2}([/-])\d{2}\1\d{4}$|^\d{1,2}[ -][A-Za-z]{3}[ -]\d{4}$/.test(text);
}
function footer(text,page,total) {
    const match=/^page\s+(\d+)\s+of\s+(\d+)$/i.exec(text.trim());
    return match && Number(match[1])===page && Number(match[2])===total;
}

export function adaptSbiPdf(layout,options={}) {
    const first=layout.pages[0];
    if (!first) return null;
    const firstHeader=first.lines.slice(0,31).findIndex(line=>headerAnchors(line));
    if (firstHeader<0 || !first.lines.slice(0,firstHeader).some(line=>brand(line.text))) return null;
    const preamble=[], rows=[];
    let rowNumber=0;
    for (const page of layout.pages) {
        if (page.rotation || !page.lines.length) fail("Rotated or textless page in recognized statement.");
        const headerIndex=page.lines.slice(0,31).findIndex(line=>headerAnchors(line));
        if (headerIndex<0) fail("Every page must repeat the supported statement header.");
        const before=page.lines.slice(0,headerIndex);
        if (before.some(line=>dateLike(line.items[0]?.text.trim() ?? "")))
            fail("Unexpected transaction before the recognized PDF header.");
        preamble.push(...before.map(line=>line.text));
        const anchors=headerAnchors(page.lines[headerIndex]);
        let current=null, ended=false;
        for (const line of page.lines.slice(headerIndex+1)) {
            if (footer(line.text,page.number,layout.pageCount)) {
                if (ended) fail("Repeated page footer.");
                ended=true;continue;
            }
            if (ended) fail("Unexpected content after the page footer.");
            if (headerAnchors(line)) fail("Multiple transaction tables on one page.");
            if (/^(?:account\s*(?:number|no\.?)|currency)\b/i.test(line.text))
                fail("Unexpected account or currency section after transaction header.");
            const cells=toColumns(line,anchors);
            if (dateLike(cells[0])) {
                if (!dateLike(cells[1])) fail("Missing or unsupported value date in PDF transaction.");
                if (!cells[6]) fail("Missing running balance in PDF transaction.");
                if (rows.length>=MAX_ROWS) fail("Statement exceeds 2,000 transaction rows.");
                current={rowNumber:++rowNumber,cells};
                rows.push(current);
            } else if (current && !cells[0] && !cells[1] && !cells[4] && !cells[5] && !cells[6] &&
                (cells[2]||cells[3])) {
                // Supported continuation: only description and/or reference.
                for (const column of [2,3]) if(cells[column]) current.cells[column]+=(current.cells[column]?" ":"")+cells[column];
            } else fail("Unrecognized transaction or footer line in PDF.");
        }
    }
    const meta=metadata(preamble,options);
    return {adapter:SBI_ADAPTER,...meta,...normalizeRows(rows,options)};
}
