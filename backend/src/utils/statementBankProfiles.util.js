// Profiled positional adapters for verified bank statement templates.
// Strict header geometry, complete row coverage, exact running balance checks.
// No personal data or account identifiers are stored in the profiles.
import { bankDate } from "./statementBankTable.util.js";
import { normalizeStatementTable, MAX_ROWS } from "./statementRows.util.js";
import { StatementUploadError } from "./statementUpload.util.js";

const profiles = [
    { bank:"PNB", id:"PNB_ONE", labels:["Date","Instrument ID","Amount(INR)","Type","Balance","Remarks"],
      x:[56.8,100.7,165.4,231,283.6,433.2], edges:[35,95,160,226,262,334,565],
      date:0, ref:1, amount:2, direction:3, balance:4, desc:5, headerless:true,
      brand:/Generated through PNB ONE|Punjab National Bank/i, account:/Statement of Account:\s*(\d{8,20})(?!\d)/i,
      footer:/^\*{3}Generated through PNB ONE|^Date:\s*\d{2}\/\d{2}\/\d{4}.*Page\s+\d+$/i },
    { bank:"AXIS", id:"AXIS_ACCOUNT", labels:["Tran Date","Chq No","Particulars","Debit","Credit","Balance","Init."],
      x:[39.7,91.7,202.8,339.3,400.1,473.1,537.8], edges:[35,87,127,319,389,451,535,558],
      date:0, ref:1, desc:2, debit:3, credit:4, balance:5, extra:6, lead:9, headerless:true,
      brand:/Statement of Axis Account No/i, account:/Statement of Axis Account No\s*:\s*(\d{8,20})(?!\d)/i,
      footer:/^(?:TRANSACTION TOTAL|CLOSING BALANCE)\b/i, terminal:/End of Statement/i },
    { bank:"HDFC", id:"HDFC_ACCOUNT", labels:["Date","Narration","Chq./Ref.No.","Value Dt","Withdrawal Amt.","Deposit Amt.","Closing Balance"],
      x:[39.9,152.7,292,361.5,405.3,491.1,564.3], edges:[28,69,282,357,401,477,554,633],
      date:0, desc:1, ref:2, valueDate:3, debit:4, credit:5, balance:6, headerless:true, repeatedPreamble:true,
      brand:/^HDFC BANK LIMITED$|www\.hdfcbank\.com/i, account:/\bAccount No\s*:\s*(\d{8,20})(?!\d)/i,
      footer:/^STATEMENT SUMMARY|^HDFC BANK LIMITED/i },
    { bank:"ICICI", id:"ICICI_SAVINGS", labels:["DATE","MODE**","PARTICULARS","DEPOSITS","WITHDRAWALS","BALANCE"],
      x:[27,75.7,158.5,387.5,443.9,545.5], edges:[24,72,154,376,435,514,590],
      date:0, extra:1, desc:2, credit:3, debit:4, balance:5, lead:5.8,
      brand:/www\.icicibank\.com|For ICICI Bank Limited/i, account:/Statement of Transactions in Savings Account Number\s*:\s*(\d{8,20})(?!\d)/i,
      footer:/^TOTAL\b/i, terminal:/^Account Related Other Information/i },
    { bank:"UCO", id:"UCO_ACCOUNT", labels:["Date","Particulars","Instrument No","Withdrawals","Deposits","Balance"],
      x:[22.3,85.2,236.7,338.3,443,535.4], edges:[18,80,233,330,410,510,580],
      date:0, desc:1, ref:2, debit:3, credit:4, balance:5,
      brand:/\bUCBA0[A-Z0-9]{6}\b|\bUCO Bank\b/i, account:/Statement for A\/c\s+(\d{8,20})(?!\d)/i,
      footer:/^Page\s+\d+\s+of\s+\d+$/i },
    { bank:"UNION", id:"UNION_ACCOUNT", labels:["Tran Id","Tran Date","Remarks","Amount (Rs.)","Balance (Rs.)"],
      x:[46.9,130.3,270.3,393.3,484.9], edges:[35,112,201,395,481,575],
      ref:0, date:1, desc:2, amount:3, balance:4,
      brand:/unionbankofindia\.co\.in|Union Bank Bhavan|\bUnion Bank of India\b/i, account:/\bAccount Number\s*:\s*(\d{8,20})(?!\d)/i,
      footer:/^Statement Legends\s*:/i }
];
const fail = reason => { throw new StatementUploadError("Unable to reconcile bank statement: "+reason,422,"BANK_LAYOUT_UNSUPPORTED"); };
const key = value => value.toLowerCase().replace(/[^a-z0-9]/g,"");
const clean = value => value.trim().replace(/\s+/g," ");
const date = value => {
    const parsed = bankDate(value.trim());
    return typeof parsed==="string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed) ? parsed : null;
};
function header(page,p) {
    for(let i=0;i<page.lines.length;i++){
        const items=page.lines[i].items;
        if(items.length!==p.labels.length||!items.every((item,j)=>key(item.text)===key(p.labels[j])))continue;
        const scale=(items.at(-1).x-items[0].x)/(p.x.at(-1)-p.x[0]);
        const offset=items[0].x-p.x[0]*scale;
        if(scale<.6||scale>1.5||items.some((item,j)=>Math.abs(item.x-p.x[j]*scale-offset)>3))fail("changed column geometry");
        return {i,scale,edges:p.edges.map(x=>x*scale+offset)};
    }
    return null;
}
function col(item,geometry) {
    const edges=geometry.edges, mid=item.x+item.width/2;
    return edges.findIndex((edge,j)=>j>0&&mid<edge)-1;
}
const blank = value => /^(?:|[-—–])$/.test(value);
function amount(value,expected) {
    if(blank(value))return "";
    const m=/^(.+?)\s*\(?\s*(DR|CR)\s*\)?$/i.exec(value);
    if(!m)return /^-?\.\d{1,2}$/.test(value)?value.replace(".", "0."):value;
    const d=m[2].toUpperCase();
    if(expected&&d!==expected)fail("conflicting amount direction");
    const v=m[1].trim();return (!expected&&d==="DR"?"-":"")+(/^\.\d{1,2}$/.test(v)?"0"+v:v);
}
const openingLabel = s=>/^(?:OPENING BALANCE|B\/F|BALANCE B\/F|BROUGHT FORWARD)$/i.test(s.trim());
const asPaise = s => {
    // Reuse exact statement amount validation (no floating point).
    const r=normalizeStatementTable([{rowNumber:0,cells:["Date","Description","Debit","Credit","Balance"]},{rowNumber:1,cells:["2000-01-01","Balance","1","",s]}],{includeImportData:true});
    if(r.invalidRowCount||r.importRows[0].balancePaise===null)fail("invalid opening or closing balance");
    return r.importRows[0].balancePaise;
};
function sameBalance(rows,opening) {
    return rows.every((r,i)=>Number.isSafeInteger(r.balancePaise)&&(!i||r.date>=rows[i-1].date)&&
        (i===0&&opening===null||BigInt(i?rows[i-1].balancePaise:opening)+(r.direction==="CREDIT"?1n:-1n)*BigInt(r.amountPaise)===BigInt(r.balancePaise)));
}
export function adaptProfiledBankPdf(layout,options={}) {
    const first=layout.pages[0];
    if(!first)return null;
    const matches=profiles.map(p=>[p,header(first,p)]).filter(([,h])=>h);
    if(!matches.length)return null;
    if(matches.length!==1)fail("ambiguous bank format");
    const [p,initial]=matches[0];
    const rows=[], metadata=[], identity=new Set();
    let geometry=initial, opening=null, closing=null, summary=null, totals=null, terminal=false;
    for(const page of layout.pages){
        if(page.rotation||!page.lines.length)fail("empty or rotated page");
        const h=header(page,p);
        if(h)geometry=h;
        else if(terminal||(!p.headerless&&!p.terminal))fail("missing transaction table header");
        const anchor=line=>line.items.some(item=>col(item,geometry)===p.date&&date(item.text));
        const anywhere=page.lines.some(anchor);
        if(!h&&!anywhere&&p.terminal&&page.number===layout.pageCount&&page.lines.some(l=>p.terminal.test(l.text))){
            metadata.push(...page.lines.map(l=>l.text));terminal=true;continue;
        }
        if(!h&&!p.headerless)fail("missing repeated header");
        let start=h?h.i+1:0;
        if(h)metadata.push(...page.lines.slice(0,h.i).map(l=>l.text));
        if(!h&&p.repeatedPreamble){
            const i=page.lines.findIndex(anchor);
            if(i===-1||!page.lines.slice(0,i).some(l=>p.account.test(l.text)))fail("missing repeated account metadata");
            metadata.push(...page.lines.slice(0,i).map(l=>l.text));
            start=i;
        }
        const end=page.lines.findIndex((line,i)=>i>=start&&p.footer.test(line.text));
        if(end!==-1){
            const foot=page.lines.slice(end);
            metadata.push(...foot.map(l=>l.text));
            if(foot.some(anchor))fail("transaction after footer");
            // Capture explicitly labelled closing balance and HDFC summary totals.
            for(let i=0;i<foot.length;i++){
                const l=foot[i];
                if((p.bank==="AXIS"&&/^TRANSACTION TOTAL\b/i.test(l.text))||(p.bank==="ICICI"&&/^TOTAL\b/i.test(l.text))){
                    const value=j=>l.items.filter(item=>col(item,geometry)===j).map(item=>clean(item.text)).join(" ");
                    totals={debit:asPaise(amount(value(p.debit),"DR")),credit:asPaise(amount(value(p.credit),"CR"))};
                    if(p.bank==="ICICI")closing=asPaise(amount(value(p.balance)));
                }
                if(/^CLOSING BALANCE\b/i.test(l.text)){
                    const b=l.items.filter(item=>col(item,geometry)===p.balance).map(item=>clean(item.text)).join(" ");
                    if(b)closing=asPaise(amount(b));
                }
                if(p.bank==="HDFC"&&/^Opening Balance Dr Count Cr Count Debits Credits Closing Bal$/i.test(l.text)){
                    const vals=foot[i+1]?.items.map(item=>clean(item.text));
                    if(vals?.length!==6)fail("incomplete statement summary");
                    summary={opening:asPaise(vals[0]),debitCount:Number(vals[1]),creditCount:Number(vals[2]),debit:asPaise(vals[3]),credit:asPaise(vals[4]),closing:asPaise(vals[5])};
                }
            }
        }
        let body=page.lines.slice(start,end===-1?undefined:end);
        // Known page labels and the Axis opening row are not transactions.
        body=body.filter(line=>{
            if(p.bank==="AXIS"&&/^Br\.?$/i.test(line.text))return false;
            if(/^Page\s+\d+\s+of\s+\d+$/i.test(line.text))return false;
            if(p.bank==="AXIS"&&/^OPENING BALANCE\b/i.test(line.text)){
                if(opening!==null||rows.length)fail("unexpected opening balance");
                const b=line.items.filter(item=>col(item,geometry)===p.balance).map(item=>clean(item.text)).join(" ");
                opening=asPaise(amount(b));return false;
            }
            return true;
        });
        const anchors=body.filter(anchor);
        if(!anchors.length)fail("no transaction rows on a data page");
        const groups=anchors.map(line=>({line,cells:Array.from({length:p.labels.length},()=>[])}));
        let previous=-1;
        for(const line of body){
            const fixed=anchors.indexOf(line);
            let idx=fixed;
            if(fixed>=0)previous=fixed;
            else {
                idx=previous;
                const next=groups[previous+1];
                if(p.lead&&next&&(Math.abs((line.y-next.line.y)-p.lead*geometry.scale)<=1.5||p.bank==="ICICI"&&Math.abs((line.y-next.line.y)-9.6*geometry.scale)<=1.5))idx=previous+1;
                if(idx<0||Math.abs(groups[idx].line.y-line.y)>45*geometry.scale)fail("unassigned table content");
            }
            for(const item of line.items){
                const j=col(item,geometry);
                if(j<0||item.rotated||["rtl","ttb"].includes(item.direction))fail("invalid table content");
                if(fixed<0&&![p.desc,p.ref,p.extra].includes(j))fail("financial value without transaction date");
                // Text can run to the edge of its box; never allow ambiguous financial columns.
                if(j!==p.desc&&(item.x<geometry.edges[j]-3||item.x+item.width>geometry.edges[j+1]+3))fail("overlapping financial columns");
                groups[idx].cells[j].push(clean(item.text));
            }
        }
        for(const group of groups){
            const c=group.cells.map(items=>items.join(" "));
            const d=date(c[p.date]),desc=c[p.desc],bal=amount(c[p.balance]);
            let debit="",credit="";
            if(p.amount!==undefined){
                let value=c[p.amount], direction=p.direction===undefined?null:c[p.direction];
                if(p.direction===undefined){
                    const m=/^(.+?)\s*\(?(Dr|Cr)\)?$/i.exec(value);
                    if(!m)fail("missing amount direction");
                    value=m[1].trim();direction=m[2];
                }
                if(/^(?:DR|D|DEBIT)$/i.test(direction))debit=amount(value,"DR");
                else if(/^(?:CR|C|CREDIT)$/i.test(direction))credit=amount(value,"CR");
                else fail("invalid amount direction");
            }else{
                debit=amount(c[p.debit],"DR");credit=amount(c[p.credit],"CR");
                if(openingLabel(desc)&&blank(debit)&&blank(credit)){
                    if(opening!==null||rows.length)fail("unexpected brought-forward balance");
                    opening=asPaise(bal);continue;
                }
            }
            if(!d||!desc||!bal||p.valueDate!==undefined&&!date(c[p.valueDate]))fail("missing necessary transaction fields");
            const ref=c[p.ref]||"";
            rows.push({rowNumber:rows.length+1,cells:[d,desc,/^(?:[-—–]|0+)$/.test(ref)?"":ref,debit,credit,bal]});
            if(rows.length>MAX_ROWS)fail("too many rows");
        }
    }
    if(!metadata.some(line=>p.brand.test(line)))fail("unverified bank identity");
    for(const line of metadata){
        const m=p.account.exec(line);if(m)identity.add(m[1]);
        if(/\bcurrency\s*[:=]?\s*(?:USD|EUR|GBP|AED|SGD|JPY|CAD|AUD)\b/i.test(line))fail("non-INR statement");
    }
    if(identity.size!==1)fail("missing or inconsistent statement account identity");
    const normalized=normalizeStatementTable([{rowNumber:0,cells:["Date","Description","Reference ID","Debit","Credit","Balance"]},...rows],{...options,includeImportData:true});
    if(normalized.invalidRowCount)fail("invalid row values");
    let importBlockedReason;
    let ordered=normalized.importRows;
    if(!sameBalance(ordered,opening))ordered=[...ordered].reverse();
    if(!sameBalance(ordered,opening)||closing!==null&&closing!==ordered.at(-1).balancePaise)fail("running balances do not reconcile");
    if(totals&&(BigInt(totals.debit)!==BigInt(normalized.debitTotalPaise)||BigInt(totals.credit)!==BigInt(normalized.creditTotalPaise)))fail("transaction totals mismatch");
    if(summary){
        const first=ordered[0],last=ordered.at(-1);
        const impliedOpening=BigInt(first.balancePaise)-(first.direction==="CREDIT"?1n:-1n)*BigInt(first.amountPaise);
        if(impliedOpening!==BigInt(summary.opening)||last.balancePaise!==summary.closing||
           summary.debitCount!==normalized.importRows.filter(r=>r.direction==="DEBIT").length||
           summary.creditCount!==normalized.importRows.filter(r=>r.direction==="CREDIT").length||
           BigInt(summary.debit)!==BigInt(normalized.debitTotalPaise)||BigInt(summary.credit)!==BigInt(normalized.creditTotalPaise)){
            importBlockedReason="The printed statement summary disagrees with the transaction rows. The running balances reconcile, but import is blocked. Obtain a fresh original statement from your bank.";
        }
    }
    const account=[...identity][0];
    if(!options.includeImportData)delete normalized.importRows;
    return {adapter:"BANK_PDF_V1",layoutId:p.id,bankHint:p.bank,accountLast4:account.slice(-4),
        ...(options.includeImportData?{stableAccountId:account,accountType:metadata.some(l=>/\bsavings\b/i.test(l))?"Savings":"BankAccount"}:{}),
        ...normalized,...(importBlockedReason?{importBlockedReason}:{})};
}
