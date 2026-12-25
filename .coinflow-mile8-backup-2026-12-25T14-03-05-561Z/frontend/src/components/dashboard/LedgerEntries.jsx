import {useState} from "react";
import TransactionClassificationEditor from "./TransactionClassificationEditor.jsx";
import { displayLedgerDate, formatPaise, groupLedgerEntries } from "../../utils/ledger.js";

export default function LedgerEntries({ entries, wallets }) {
  const [editing,setEditing]=useState(null);
  const names = new Map(wallets.map(w => [String(w._id), w.accName]));
  const name = id => names.get(String(id)) || "Account (unavailable)";
  if (!entries.length) return <p className="py-5 text-center text-sm" style={{ color: "var(--text-muted)" }}>No transactions match this view.</p>;

  return (
    <ul className="space-y-1">
      {groupLedgerEntries(entries).map(({ key, tx, paired }) => {
        const transfer = tx.type === "transfer";
        const duplicate = tx.reviewStatus === "DUPLICATE" || paired?.reviewStatus === "DUPLICATE";
        const review = tx.reviewStatus === "NEEDS_REVIEW" || paired?.reviewStatus === "NEEDS_REVIEW";
        return (
          <li key={key} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0" style={{ borderColor: "var(--border-color)" }}>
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
                {tx.category || "General"} · {tx.source || "Unknown source"}
                {transfer ? (paired ? " · Transfer" : " · Transfer leg") : " · " + tx.type}
              </p>
              {tx.merchant && <p className="mt-1 text-xs" style={{color:"var(--text-muted)"}}>Merchant: {tx.merchant}</p>}
              {!transfer && !duplicate && tx.type!=="adjustment" && editing!==tx._id && <button type="button" className="mt-1 text-xs font-semibold hover:underline" style={{color:"var(--accent)"}} onClick={()=>setEditing(tx._id)}>Edit category / type</button>}
              {duplicate && <p className="mt-1 text-xs font-medium" style={{ color: "var(--text-muted)" }}>Marked duplicate — excluded from ledger deltas</p>}
              {review && <p className="mt-1 text-xs font-medium text-amber-600">Needs review — excluded from ledger deltas</p>}
            </div>
            <div className="text-right">
              <p className={"whitespace-nowrap text-sm font-bold " + (duplicate ? "opacity-60 line-through" : transfer ? "" : tx.direction === "CREDIT" ? "text-emerald-600" : "text-red-500")}>
                {paired ? "" : tx.direction === "CREDIT" ? "+" : "−"}{formatPaise(tx.amountPaise)}
              </p>
              {!paired && <p className="text-xs" style={{ color: "var(--text-muted)" }}>{tx.direction}</p>}
            </div>
            {editing===tx._id && !transfer && !duplicate && <TransactionClassificationEditor key={tx._id} tx={tx} onClose={()=>setEditing(null)} />}
          </li>
        );
      })}
    </ul>
  );
}
