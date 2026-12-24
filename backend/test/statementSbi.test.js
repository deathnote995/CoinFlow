import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createStatementPreview} from "../src/services/statementPreview.service.js";
import {previewInWorker} from "../src/services/statementPreviewWorker.service.js";
import {adaptSbiPdf,adaptSbiTable,findSbiHeader} from "../src/utils/statementSbi.util.js";
import {groupPdfLines} from "../src/utils/statementPdf.util.js";
const load=name=>readFile(new URL("../../samples/"+name,import.meta.url));
const envelope=(file,password="")=>{
    const pass=Buffer.from(password),prefix=Buffer.alloc(2);
    prefix.writeUInt16BE(pass.length);
    return Buffer.concat([prefix,pass,file]);
};
const header=["Txn Date","Value Date","Description","Ref No./Cheque No.","Debit","Credit","Balance"];
const preamble=[["State Bank of India - Synthetic Statement"],["Account Number: XXXX4821"],["Currency: INR"]];
const sampleRows=[
    ["1 Jan 2025","1 Jan 2025","Sample purchase","DEMO-001","100.00","","900.00"],
    ["2 Jan 2025","2 Jan 2025","Sample credit","DEMO-002","","500.00","1400.00"],
    ["3 Jan 2025","3 Jan 2025","Sample withdrawal","DEMO-003","200.00","","1200.00"]
];
const table=rows=>rows.map((cells,i)=>({rowNumber:i+1,cells}));
const verify=result=>{
    assert.equal(result.adapter,"SBI_STYLE_V1");
    assert.equal(result.bankHint,"SBI");assert.equal(result.accountLast4,"4821");
    assert.equal(result.validRowCount,3);assert.equal(result.invalidRowCount,0);
    assert.equal(result.debitTotalPaise,"30000");assert.equal(result.creditTotalPaise,"50000");
    assert.equal(result.previewRows[0].date,"2025-01-01");
    assert.equal(result.previewRows[0].referenceId,"DEMO-001");
    assert.equal(result.previewRows[2].balancePaise,120000);
    assert.ok(result.previewRows.every(row=>row.type==="unclassified"));
};
test("SBI CSV adapter extracts preamble, masked account hint and exact debit/credit totals",async()=>{
    const result=await createStatementPreview(await load("synthetic-sbi-statement.csv"),"csv");
    verify(result);assert.equal(result.status,"PREVIEW_READY");assert.equal(result.transactionsImported,0);
});
test("SBI header without brand is layout only; generic CSV still works",async()=>{
    const result=adaptSbiTable(table([header,...sampleRows]));
    assert.equal(result.bankHint,null);assert.equal(result.accountLast4,null);
    assert.equal(findSbiHeader(table([["Unknown Bank"],header,...sampleRows])),-1);
    const generic=await createStatementPreview(Buffer.from("Date,Description,Debit,Credit\n2025-01-01,Example,1,"),"csv");
    assert.equal(generic.adapter,"GENERIC_INR_V1");
});
test("SBI tabular invalid math and calendar values get flagged, not guessed",()=>{
    const bad=[...sampleRows.map(row=>[...row])];
    bad[0][4]="10.001";bad[1][0]="31 Feb 2025";bad[2][5]="5.00";
    const result=adaptSbiTable(table([...preamble,header,...bad]));
    assert.equal(result.invalidRowCount,3);assert.equal(result.validRowCount,0);
    assert.equal(result.debitTotalPaise,"0");assert.equal(result.creditTotalPaise,"0");
});
test("SBI tabular conflicting accounts, non-INR and repeated headers rejected",()=>{
    for(const extra of [["Account Number: XXXX9999"],["Currency: USD"]])
        assert.throws(()=>adaptSbiTable(table([...preamble,extra,header,...sampleRows])),error=>error.code==="SBI_LAYOUT_UNSUPPORTED");
    assert.throws(()=>adaptSbiTable(table([...preamble,header,sampleRows[0],header,sampleRows[1]])),/Repeated table/);
});
const xs=[35,125,220,405,565,650,735];
function line(cells,y) {
    return cells.flatMap((text,i)=>text?[{text,x:xs[i],y,width:text.length*4,height:10,direction:"ltr",rotated:false}]:[]);
}
function page(number,rows,extra=[]){
    const items = [
        ...preamble.flatMap((cells,i)=>line(cells,555-i*18)),
        ...line(header,475),...rows.flatMap((cells,i)=>line(cells,450-i*45)),
        ...extra,...line(["Page "+number+" of 2"],40)
    ];
    return {number,rotation:0,lines:groupPdfLines(items)};
}
function layout(extra=[]){
    return {pageCount:2,pages:[page(1,sampleRows.slice(0,2),line(["","","continued narration"],435)),
        page(2,sampleRows.slice(2),extra)]};
}
test("SBI positioned PDF supports repeated page headers, blank amount columns and wrapped narration",()=>{
    const result=adaptSbiPdf(layout());verify(result);
    assert.match(result.previewRows[0].description,/continued narration/);
});
test("SBI PDF refuses overlapping columns, missing header, unknown lines and mixed accounts",()=>{
    const bad=layout([{text:"crossing column",x:550,y:435,width:80,height:10}]);
    assert.throws(()=>adaptSbiPdf(bad),/overlaps/);
    const shifted=layout([{text:"10.00",x:610,y:435,width:20,height:10}]);
    assert.throws(()=>adaptSbiPdf(shifted),/not aligned/);
    const missing=layout();missing.pages[1].lines=missing.pages[1].lines.filter(line=>line.y!==475);
    assert.throws(()=>adaptSbiPdf(missing),/repeat/);
    const unknown=layout(line(["Unexpected line"],435));
    assert.throws(()=>adaptSbiPdf(unknown),/Unrecognized/);
    const mixed=layout();mixed.pages[1].lines.find(line=>line.text.startsWith("Account Number")).text="Account Number: XXXX9999";
    assert.throws(()=>adaptSbiPdf(mixed),/Multiple or inconsistent/);
});
test("SBI real XLSX fixture is recognized through worker",async()=>{
    const result=await previewInWorker(await load("synthetic-sbi-statement.xlsx"),"xlsx");
    verify(result);assert.equal(result.transactionsImported,0);
});
test("SBI real PDF normal/encrypted fixtures and unsafe layout fallback",async()=>{
    const result=await previewInWorker(envelope(await load("synthetic-sbi-statement.pdf")),"pdf");
    verify(result);assert.equal(result.status,"PREVIEW_READY");assert.equal(result.transactionsImported,0);
    assert.match(result.previewRows[0].description,/continued narration/);
    const encrypted=await previewInWorker(envelope(await load("synthetic-sbi-protected.pdf"),"CoinFlow123!"),"pdf");
    verify(encrypted);
    const ambiguous=await previewInWorker(envelope(await load("synthetic-sbi-ambiguous.pdf")),"pdf");
    assert.equal(ambiguous.status,"PDF_TEXT_READY");assert.equal(ambiguous.transactionsImported,0);
    assert.equal(ambiguous.previewRows,undefined);
});
