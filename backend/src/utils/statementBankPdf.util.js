// Conservative positioned-text adapter for bank exports with explicit
// date / narration / debit / credit / running balance columns.
// No OCR, no arbitrary text-to-money guesses. Candidate geometry must produce
// a unique complete, reconciled financial table.
import {headerMap,normalizeStatementTable,MAX_ROWS} from "./statementRows.util.js";
import {bankMetadata,bankDate} from "./statementBankTable.util.js";
import {StatementUploadError} from "./statementUpload.util.js";
const clean=s=>s.trim().replace(/\s+/g," ");
const normalizedDate=s=>{const x=bankDate(s);return typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)?x:null;};
const footer=s=>/^(?:page(?:\s+no\.?)?\s*[:.]?\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*\/\s*\d+)$/i.test(s.trim());
function findHeader(page){
    for(let i=0;i<Math.min(60,page.lines.length);i++){
        const line=page.lines[i],items=line.items;
        for(const merge of [false,true]){
            const groups=[];
            for(const item of items){
                const prev=groups.at(-1);
                if(merge&&prev&&item.x-(prev.x+prev.width)<3){prev.text+=" "+item.text.trim();prev.width=item.x+item.width-prev.x;}
                else groups.push({...item,text:clean(item.text)});
            }
            try{
                const {map,pair}=headerMap(groups.map(g=>g.text));
                if(!pair||map.balance===undefined||groups.length<5||groups.length>12) continue;
                return {i,groups,map};
            }catch(err){if(!(err instanceof StatementUploadError))throw err;}
        }
    }return null;
}
function attempt(layout,alignment,vertical,options){
    const result=[],preamble=[];
    let recognized=false;
    for(const page of layout.pages){
        if(page.rotation||!page.lines.length)return null;
        const h=findHeader(page);
        if(!h)return null;
        recognized=true;
        preamble.push(...page.lines.slice(0,h.i).map(l=>l.text));
        const anchors=h.groups.map(g=>alignment==="center"?g.x+g.width/2:g.x);
        const bounds=[-Infinity,...anchors.slice(1).map((a,i)=>alignment==="center"?(a+anchors[i])/2:a-2),Infinity];
        const body=page.lines.slice(h.i+1).filter(l=>!footer(l.text));
        const col=item=>bounds.findIndex((b,j)=>j>0&&(alignment==="center"?item.x+item.width/2:item.x)<b)-1;
        const starts=body.filter(l=>l.items.some(item=>col(item)===h.map.date&&normalizedDate(item.text)));
        if(!starts.length)return null;
        const groups=starts.map(s=>({y:s.y,cells:Array(h.groups.length).fill("")}));
        for(const line of body){
            let index=-1;
            if(vertical==="center"){
                let best=Infinity;for(let i=0;i<groups.length;i++){const dist=Math.abs(groups[i].y-line.y);if(dist<best){index=i;best=dist;}}
                if(best>24)return null;
            }else{
                index=groups.findLastIndex(g=>g.y>=line.y-1);
                if(index<0||groups[index].y-line.y>35)return null;
            }
            for(const item of line.items){
                const j=col(item);
                if(j<0||item.rotated||["rtl","ttb"].includes(item.direction))return null;
                if(item.x<bounds[j]-2||item.x+item.width>bounds[j+1]+2)return null;
                groups[index].cells[j]+=(groups[index].cells[j]?" ":"")+clean(item.text);
            }
        }
        for(const {cells} of groups){
            const at=key=>cells[h.map[key]]??"";
            const amt=(v,direction)=>{
                if(/^[-—]$/.test(v))return "";
                const m=/^(.+?)\s*(DR|CR)$/i.exec(v);
                if(!m)return v;
                if(direction&&m[2].toUpperCase()!==direction)return "INVALID";
                return (!direction&&m[2].toUpperCase()==="DR"?"-":"")+m[1];
            };
            result.push({rowNumber:result.length+1,cells:[bankDate(at("date")),at("description"),at("reference"),amt(at("debit"),"DR"),amt(at("credit"),"CR"),amt(at("balance"))]});
            if(result.length>MAX_ROWS)return null;
        }
    }
    if(!recognized||result.length<2)return null;
    const meta=bankMetadata(preamble,options);
    if(!meta.bankHint)return null;
    const normalized=normalizeStatementTable([{rowNumber:0,cells:["Date","Description","Reference ID","Debit","Credit","Balance"]},...result],{...options,includeImportData:true});
    if(normalized.invalidRowCount)return null;
    const valid=rows=>rows.every((r,i)=>Number.isSafeInteger(r.balancePaise)&&(i===0||
        (r.date>=rows[i-1].date&&BigInt(rows[i-1].balancePaise)+(r.direction==="CREDIT"?1n:-1n)*BigInt(r.amountPaise)===BigInt(r.balancePaise))));
    if(!valid(normalized.importRows)&&!valid([...normalized.importRows].reverse()))return null;
    return {adapter:"BANK_PDF_V1",...meta,...normalized};
}
export function adaptBankPdf(layout,options={}){
    const matches=[];
    for(const alignment of ["left","center"]) for(const vertical of ["start","center"]){
        try{const r=attempt(layout,alignment,vertical,options);if(r)matches.push(r);}
        catch(err){if(!(err instanceof StatementUploadError))throw err;}
    }
    if(!matches.length)return null;
    const signature=r=>JSON.stringify(r.importRows);
    if(matches.some(r=>signature(r)!==signature(matches[0])))return null;
    const result=matches[0];
    if(!options.includeImportData)delete result.importRows;
    return result;
}
