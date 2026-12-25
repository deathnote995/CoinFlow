import { createHash, createHmac } from "node:crypto";
import { dateOnlyStart, indianDayBounds } from "./statementIngestion.util.js";
import { autoCategorizeTransaction } from "../services/categorisation.service.js";

export const STATEMENT_NAMESPACE = "bank-statement-v1";
const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const BANK_NAMES = { SBI:"State Bank of India", AXIS:"Axis Bank", PNB:"Punjab National Bank", HDFC:"HDFC Bank", ICICI:"ICICI Bank" };
export function importPlan(data, {now=Date.now(),secret=process.env.ACCOUNT_IDENTITY_SECRET}={}) {
    if(data.status!=="PREVIEW_READY"||data.invalidRowCount!==0||!data.importRows?.length||
        data.importRows.length!==data.rowCount) return null;
    const list=data.importRows;
    const evidence={
        source:"STATEMENT",sourceNamespace:STATEMENT_NAMESPACE,
        institutionCode:data.bankHint??null,institutionName:BANK_NAMES[data.bankHint]??null,
        accountLast4:data.accountLast4??null,accType:data.accountType??"BankAccount",
        stableAccountId:null
    };
    // The raw account number never leaves the parser/plan step or enters storage.
    // It is keyed with a secret before staging; the discovery service derives
    // a separate user-scoped binding digest.
    if(data.stableAccountId&&evidence.institutionCode&&evidence.accountLast4) {
        if(!/^[a-f0-9]{64}$/i.test(secret??"")) throw new Error("Account identity secret not configured.");
        evidence.stableAccountId=createHmac("sha256",Buffer.from(secret,"hex")).update(data.stableAccountId).digest("hex");
    }
    const sourceSignature=hash(list.map(r=>[r.date,r.description,r.direction,r.amountPaise,r.balancePaise,r.referenceId]));
    const counts=new Map();
    const rows=list.map(row=>{
        const normalizedDescription=row.description.trim().replace(/\s+/g," ");
        const category=autoCategorizeTransaction(normalizedDescription);
        // Only recognizable spend categories or explicit earnings are classified.
        // Other movements can be transfers, ATM withdrawals or investments.
        const type=row.direction==="DEBIT"&&["Food","Transport","Shopping","Utilities","Entertainment"].includes(category)
            ?"expense":row.direction==="CREDIT"&&/\b(?:salary|interest|dividend|payroll)\b/i.test(normalizedDescription)
            ?"income":"unclassified";
        const signature=hash([row.date,normalizedDescription,row.direction,row.amountPaise,row.referenceId,row.balancePaise]);
        const occurrence=(counts.get(signature)??0)+1;counts.set(signature,occurrence);
        // A running balance or real reference provides stronger overlap evidence.
        // Without either, use the full normalized file's signature to avoid
        // silently dropping an unrelated coincidentally identical transaction.
        const stable = row.balancePaise!==null || (row.referenceId&&!/^0+$/.test(row.referenceId));
        return {sourceRecordId:hash([stable?"record":"file",stable?signature:sourceSignature,signature,occurrence]),
            date:row.date,datePrecision:"DATE",description:normalizedDescription,
            direction:row.direction,amountPaise:row.amountPaise,type,category,
            referenceId:row.referenceId,reportedBalancePaise:row.balancePaise};
    });
    // Confirm chronological continuity and never substitute available balance.
    const validOrder=ordered=>ordered.every((r,i)=>Number.isSafeInteger(r.balancePaise)&&
        (i===0||(r.date>=ordered[i-1].date&&BigInt(ordered[i-1].balancePaise)+(r.direction==="CREDIT"?1n:-1n)*BigInt(r.amountPaise)===BigInt(r.balancePaise))));
    let ordered=list;
    if(!validOrder(ordered)) ordered=[...list].reverse();
    let closingBalance=null;
    if(list.length>=2&&validOrder(ordered)) {
        const last=ordered.at(-1);
        const asOf=indianDayBounds(dateOnlyStart(last.date)).end;
        if(asOf.getTime()<=now) closingBalance={amountPaise:last.balancePaise,asOf:asOf.toISOString()};
    }
    return {evidence,rows,closingBalance};
}
