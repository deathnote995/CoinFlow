import {useState} from "react";
import TransactionClassificationEditor from "./TransactionClassificationEditor.jsx";
import { displayLedgerDate, formatPaise, groupLedgerByPeriod } from "../../utils/ledger.js";

export default function LedgerEntries({ entries, wallets, grouping="month", editable=true }) {
  const [editing,setEditing]=useState(null);
  const names = new Map(wallets.map(w => [String(w._id), w.accName]));
  const name = id => names.get(String(id)) || "Account (unavailable)";
  if (!entries.length) return <p className="py-5 text-center text-sm" style={{ color: "var(--text-muted)" }}>No transactions match this view.</p>;

  return (
    <div className="space-y-4">
      {groupLedgerByPeriod(entries,grouping).map(group=><section key={group.key} aria-label={group.label}>
        <h3 className="rounded-lg px-3 py-2 text-sm font-bold" style={{background:"var(--bg-subtle)",color:"var(--text-main)"}}>{group.label}</h3>
        <ul className="px-1 sm:px-2">
      {group.entries.map(({ key, tx, paired }) => {
        const transfer = tx.type === "transfer";
        const duplicate = tx.reviewStatus === "DUPLICATE" || paired?.reviewStatus === "DUPLICATE";
        const review = tx.reviewStatus === "NEEDS_REVIEW" || paired?.reviewStatus === "NEEDS_REVIEW";
        const channel=({UPI:"UPI",CARD:"Card",BANK_TRANSFER:"Bank transfer",ATM_CASH:"ATM / cash",AUTO_DEBIT:"Automatic debit",CHEQUE:"Cheque",BANK_ADJUSTMENT:"Bank entry"})[tx.paymentChannel];
        const unspecified=tx.type==="unclassified"&&(!tx.category||tx.category==="General")&&tx.classificationOrigin!=="USER";
        const canEdit=editable&&!transfer&&!duplicate&&!review&&tx.type!=="adjustment";
        const marker=transfer?"⇄":tx.direction==="CREDIT"?"↙":"↗";
        return (
          <li key={key} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0" style={{ borderColor: "var(--border-color)" }}>
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-lg font-bold"
              style={{background:"var(--bg-subtle)",color:transfer?"var(--text-muted)":tx.direction==="CREDIT"?"#16a34a":"var(--accent)"}}>{marker}</span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{tx.description}</p>
              <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                {transfer && tx.relatedWalletId
                  ? tx.direction === "DEBIT"
                    ? name(tx.walletId) + " → " + name(tx.relatedWalletId)
                    : name(tx.relatedWalletId) + " → " + name(tx.walletId)
                  : name(tx.walletId)}
                {" · "}{displayLedgerDate(tx)}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                {unspecified ? (channel?channel+" · ":"")+"Unspecified purpose" : tx.category || "General"} · {tx.source || "Unknown source"}
                {transfer ? (paired ? " · Transfer" : " · Transfer leg") : tx.type==="unclassified" ? " · Movement" : " · " + tx.type}
              </p>
              {tx.merchant && <p className="mt-1 text-xs" style={{color:"var(--text-muted)"}}>Merchant: {tx.merchant}</p>}
              {tx.classificationOrigin==="AI"&&<p className="mt-1 text-xs" style={{color:"var(--text-muted)"}}>AI-inferred category</p>}
              {canEdit && unspecified && editing!==tx._id && <button type="button" className="mt-1 text-xs hover:underline" style={{color:"var(--text-muted)"}} onClick={()=>setEditing(tx._id)}>Clarify purpose (optional)</button>}
              {duplicate && <p className="mt-1 text-xs font-medium" style={{ color: "var(--text-muted)" }}>Marked duplicate — excluded from ledger deltas</p>}
              {review && <p className="mt-1 text-xs font-medium text-amber-600">Needs review — excluded from ledger deltas</p>}
            </div>
            <div className="text-right">
              <p className={"whitespace-nowrap text-sm font-bold " + (duplicate ? "opacity-60 line-through" : transfer ? "" : tx.direction === "CREDIT" ? "text-emerald-600" : "text-red-500")}>
                {paired ? "" : tx.direction === "CREDIT" ? "+" : "−"}{formatPaise(tx.amountPaise)}
              </p>
              {!paired && <p className="text-xs" style={{ color: "var(--text-muted)" }}>{tx.direction}</p>}
            </div>
            {canEdit && !unspecified && editing!==tx._id && <button type="button" className="rounded px-2 py-1 text-lg leading-none hover:opacity-75" aria-label={"Correct category for "+tx.description} title="Correct category or type" onClick={()=>setEditing(tx._id)}>⋯</button>}
            {canEdit && editing===tx._id && <TransactionClassificationEditor key={tx._id} tx={tx} onClose={()=>setEditing(null)} />}
          </li>
        );
      })}
        </ul>
      </section>)}
    </div>
  );
}
