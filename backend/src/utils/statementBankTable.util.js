import {normalizeStatementTable, headerMap} from "./statementRows.util.js";
import {StatementUploadError} from "./statementUpload.util.js";

const names={SBI:/\b(?:state bank of india|SBI)\b/i,AXIS:/\baxis bank\b/i,PNB:/\b(?:punjab national bank|PNB)\b/i,HDFC:/\bhdfc bank\b/i,ICICI:/\bicici bank\b/i,UCO:/\buco bank\b/i,UNION:/\bunion bank of india\b/i,BOB:/\bbank of baroda\b/i,KOTAK:/\bkotak mahindra bank\b/i,CANARA:/\bcanara bank\b/i};
const text=cell=>String(cell?.value??cell??"").trim();
const problem=message=>{throw new StatementUploadError(message,422,"BANK_LAYOUT_UNSUPPORTED");};
export function bankMetadata(lines,options={}){
    // Institution hints only from explicit bank names, not transaction narration.
    const banks=Object.entries(names).filter(([,pattern])=>lines.some(l=>pattern.test(l))).map(([bank])=>bank);
    const accounts=new Set();
    let accountType="BankAccount";
    for(const line of lines){
        const m=/\b(?:account\s*(?:number|no\.?|#)|a\/?c\s*(?:number|no\.?))\s*[:=-]?\s*(\d{8,20}|[Xx*•]{2,}\d{4})(?![\dXx])/i.exec(line);
        if(m) accounts.add(m[1]);
        if(/\bcurrency\s*[:=]?\s*(?:USD|EUR|GBP|AED|SGD|JPY|CAD|AUD)\b/i.test(line)) problem("Only INR statements are supported.");
        if(/\b(?:account type|account description)\s*[:=]?\s*.*\bsavings\b/i.test(line)) accountType="Savings";
    }
    if(banks.length>1||accounts.size>1) problem("Multiple bank or account identities detected.");
    const account=[...accounts][0]??null;
    return {bankHint:banks[0]??null,accountLast4:account?.slice(-4)??null,
        ...(options.includeImportData?{stableAccountId:account&&/^\d{8,20}$/.test(account)?account:null,accountType}:{})};
}
export function bankDate(cell){
    if(cell?.kind==="number") return cell;
    const raw=text(cell);
    const short=/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/.exec(raw);
    if(short) return (short[3].length===2?"20":"")+short[3]+"-"+short[2].padStart(2,"0")+"-"+short[1].padStart(2,"0");
    const month=/^(\d{1,2})[ /-]([A-Za-z]{3})[ /-](\d{2}|\d{4})$/.exec(raw);
    if(month){
        const n=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(month[2].toLowerCase());
        if(n>=0) return (month[3].length===2?"20":"")+month[3]+"-"+String(n+1).padStart(2,"0")+"-"+month[1].padStart(2,"0");
    }
    return cell;
}
export function findBankTableHeader(table){
    for(let i=1;i<Math.min(table.length,31);i++){
        try{
            headerMap(table[i].cells);
            const meta=bankMetadata(table.slice(0,i).map(row=>row.cells.map(text).filter(Boolean).join(" ")));
            if(meta.bankHint) return i;
        }catch(err){if(!(err instanceof StatementUploadError))throw err;}
    }
    return -1;
}
export function adaptBankTable(table,options={}){
    const i=findBankTableHeader(table);
    if(i<0)return null;
    const meta=bankMetadata(table.slice(0,i).map(row=>row.cells.map(text).filter(Boolean).join(" ")),options);
    const {map}=headerMap(table[i].cells);
    const result=normalizeStatementTable([table[i],...table.slice(i+1).map(row=>{
        const cells=[...row.cells];cells[map.date]=bankDate(cells[map.date]);
        for(const field of ["debit","credit"]) if(map[field]!==undefined&&/^[-—]$/.test(text(cells[map[field]])))cells[map[field]]="";
        return {...row,cells};
    })],options);
    return {adapter:"BANK_TABLE_V1",...meta,...result};
}
