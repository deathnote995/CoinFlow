// SBI internet banking export with centered cells, wrapped narration and
// DR/CR suffixes. Geometry is verified against the observed template.
import { normalizeStatementTable, MAX_ROWS } from "./statementRows.util.js";
import { StatementUploadError } from "./statementUpload.util.js";

const fail = () => { throw new StatementUploadError("Unsupported or inconsistent SBI centered statement.",422,"SBI_LAYOUT_UNSUPPORTED"); };
const brand = line => /^state bank of india$/i.test(line.text.trim());
const norm = value => value.trim().toLowerCase().replace(/\s+/g,"");
const labels = ["txndate","valuedate","description","debit","credit","balance"];
const expected = [50,120,230,405,470,545];
const edges = [15,85,150,310,375,437.5,507.5,590];
const datePattern = /^\d{2}-\d{2}-(?:\d{2}|\d{4})$/;
function date(value) {
    if(!datePattern.test(value)) fail();
    const [d,m,y]=value.split("-");
    return d+"/"+m+"/"+(y.length===2?"20"+y:y);
}
function header(page) {
    for (let i=1;i<page.lines.length-1;i++) {
        const line=page.lines[i];
        if(line.items.length!==6 || !line.items.every((item,j)=>norm(item.text)===labels[j])) continue;
        if(!/^ref\s*\/\s*cheque$/i.test(page.lines[i-1].text.trim()) || !/^no\.?$/i.test(page.lines[i+1].text.trim())) continue;
        const centers=line.items.map(item=>item.x+item.width/2);
        const scale=(centers[5]-centers[0])/495;
        const offset=centers[0]-50*scale;
        if(scale<0.5||scale>2||centers.some((x,j)=>Math.abs(x-(expected[j]*scale+offset))>2.2*scale)) fail();
        return {end:i+1,scale,offset,bounds:edges.map(x=>x*scale+offset)};
    }
    return null;
}
function money(raw, expectedDirection) {
    if(/^[-—]$/.test(raw)||!raw) return "";
    const m=/^([\d,]+(?:\.\d{1,2})?)\s*(DR|CR)$/i.exec(raw);
    if(!m || (expectedDirection && m[2].toUpperCase()!==expectedDirection)) fail();
    return (expectedDirection || m[2].toUpperCase()==="CR"?"":"-")+m[1];
}
function rowCells(page,h,rows) {
    const lines=page.lines.slice(h.end+1);
    const footer=lines.findIndex(line=>/^page no\.?\s*:\s*\d+$/i.test(line.text));
    if(footer<0||footer!==lines.length-1||Number(lines[footer].text.match(/\d+$/)[0])!==page.number) fail();
    const body=lines.slice(0,footer);
    const anchors=body.filter(line=>line.items.some(item=>item.x>=h.bounds[0]-1&&item.x+item.width<=h.bounds[1]+1&&datePattern.test(item.text.trim())));
    if(!anchors.length) fail();
    // The template has 30pt high rows; each field may occupy 1–3 baselines.
    const spacing=30*h.scale;
    if(anchors.some((a,i)=>i&&Math.abs(anchors[i-1].y-a.y-spacing)>2*h.scale)) fail();
    const groups=anchors.map(a=>({y:a.y,cells:Array.from({length:7},()=>[])}));
    for(const line of body) {
        const i=Math.round((anchors[0].y-line.y)/spacing);
        const row=groups[i];
        if(!row||Math.abs(row.y-line.y)>spacing/2-0.1) fail();
        for(const item of line.items) {
            if(item.rotated||["rtl","ttb"].includes(item.direction)) fail();
            const mid=item.x+item.width/2;
            const col=h.bounds.findIndex((edge,j)=>j>0&&mid<edge)-1;
            if(col<0||item.x<h.bounds[col]-1.4*h.scale||item.x+item.width>h.bounds[col+1]+1.4*h.scale) fail();
            row.cells[col].push(item.text.trim());
        }
    }
    for(const row of groups) {
        const c=row.cells.map(items=>items.join(" "));
        date(c[1]);
        if(!c[2]||!c[6]) fail();
        if(rows.length>=MAX_ROWS) fail();
        rows.push({rowNumber:rows.length+1,cells:[date(c[0]),c[2],/^[-—]$/.test(c[3])?"":c[3],money(c[4],"DR"),money(c[5],"CR"),money(c[6])]});
    }
}
export function adaptCenteredSbi(layout,options={}) {
    const first=layout.pages[0];
    if(!first?.lines.some(brand)||!header(first)) return null;
    const rows=[],accounts=new Set();
    let savings=false, ended=false;
    for(const page of layout.pages) {
        if(page.rotation||!page.lines.some(brand)) fail();
        const h=header(page);
        const before=h?page.lines.slice(0,h.end-2):page.lines;
        for(const {text} of before) {
            const account=/^account\s*(?:number|no\.?)\s*:\s*(\d{8,20}|[Xx*•]+\d{4})\s*$/i.exec(text);
            if(account) accounts.add(account[1]);
            else if(/^account\s*(?:number|no\.?)\b/i.test(text)) fail();
            if(/\bcurrency\s*:\s*(?!INR\b)[A-Z]{3}\b/i.test(text)) fail();
            if(/account description\s*:\s*.*savings/i.test(text)) savings=true;
        }
        if(!h) {
            // Only a recognized terminal disclaimer page may omit the header.
            if(page.number!==layout.pageCount||!page.lines.some(l=>/computer generated statement/i.test(l.text))||page.lines.some(l=>l.items.some(i=>datePattern.test(i.text.trim())&&i.x<100))) fail();
            ended=true; continue;
        }
        if(ended) fail();
        rowCells(page,h,rows);
    }
    if(accounts.size>1) fail();
    const account=[...accounts][0]??null;
    const result=normalizeStatementTable([{rowNumber:0,cells:["Date","Description","Reference ID","Debit","Credit","Balance"]},...rows],options);
    if(result.invalidRowCount) fail();
    // Reconcile every adjacent reported balance; do not import a partial or
    // wrongly assigned column result. BigInt avoids integer overflow.
    const full=normalizeStatementTable([{rowNumber:0,cells:["Date","Description","Reference ID","Debit","Credit","Balance"]},...rows],{...options,includeImportData:true}).importRows;
    for(let i=1;i<full.length;i++) {
        const a=full[i-1],b=full[i];
        if(b.date<a.date||BigInt(a.balancePaise)+(b.direction==="CREDIT"?1n:-1n)*BigInt(b.amountPaise)!==BigInt(b.balancePaise)) fail();
    }
    return {adapter:"SBI_STYLE_V1",bankHint:"SBI",accountLast4:account?.slice(-4)??null,
        ...(options.includeImportData?{stableAccountId:account&&/^\d{8,20}$/.test(account)?account:null, accountType:savings?"Savings":"BankAccount"}:{}),...result};
}
