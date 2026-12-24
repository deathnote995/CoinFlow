import { useEffect, useRef, useState } from "react";
import { useLedgerHistory } from "../../hooks/useLedgerHistory.js";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { fetchTransactionReview } from "../../services/transactionReviewApi.js";
import { displayLedgerDate, formatPaise, groupLedgerEntries } from "../../utils/ledger.js";

const muted = { color: "var(--text-muted)" };
const border = { borderColor: "var(--border-color)" };
const secondaryClass = "rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50";

function Activity({ transactions, walletName }) {
  return <div className="space-y-2">
    {transactions.map(tx => <div key={tx._id} className="rounded-lg border p-3" style={border}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words text-sm font-semibold">{tx.description}</span>
        <span className="whitespace-nowrap text-sm font-bold">{tx.direction === "DEBIT" ? "−" : "+"}{formatPaise(tx.amountPaise)}</span>
      </div>
      <p className="mt-1 text-xs" style={muted}>{walletName(tx.walletId)} · {tx.source} · {tx.type}</p>
      <p className="text-xs" style={muted}>{displayLedgerDate(tx)} · {tx.direction}{tx.datePrecision === "DATE" ? " · Time unknown" : ""}</p>
      <p className="mt-1 text-xs font-semibold">{tx.reviewStatus === "NEEDS_REVIEW" ? "Needs review" : tx.reviewStatus === "DUPLICATE" ? "Duplicate" : "Accepted"}</p>
    </div>)}
  </div>;
}

function ReviewDetails({ transactionId, walletName, onClose, onResolved, busy, blocked }) {
  const submitReview = useDashboardStore(s => s.submitLedgerReview);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const guard = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchTransactionReview(transactionId, controller.signal).then(response => {
      if (active) { setData(response); setSelected(""); }
    }).catch(error => {
      if (active) setError(error.message || "Unable to load review.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [transactionId, reload]);

  function refreshDetails() {
    setLoading(true); setError(""); setData(null); setReload(n => n + 1);
  }

  async function resolve(decision) {
    if (guard.current || busy || blocked || !data?.pending) return;
    if (decision === "ACCEPT" && !data.canAccept) return;
    if (decision === "MARK_DUPLICATE" && !selected) return;
    const message = decision === "ACCEPT"
      ? "Confirm that this is a separate genuine transaction. Its eligible ledger delta will be applied. This decision cannot be undone in this version."
      : "Confirm that the selected accepted activity represents the same payment. The pending entry will be retained but excluded. This decision cannot be undone in this version.";
    if (!window.confirm(message)) return;
    guard.current = true;
    setError("");
    try {
      const response = await submitReview(transactionId, decision === "ACCEPT" ? { decision } : { decision, candidateId: selected });
      if (response) onResolved((response.result.replay ? "This decision was already recorded." : "Review resolved successfully.") +
        (response.refreshed ? "" : " Balance refresh failed; use Refresh to retry."));
    } catch (err) {
      setError((err.message || "Unable to resolve review.") +
        (err.status === 409 ? " Reload the details to check current review status." :
          !err.status || err.status >= 500 ? " The outcome may be uncertain. Retry the same decision or reload details." : ""));
    } finally { guard.current = false; }
  }

  const unavailable = busy || blocked || loading;
  return <div className="space-y-4 rounded-xl border p-4" style={border}>
    <div className="flex flex-wrap justify-between gap-2">
      <h3 className="text-base font-bold">Review transaction</h3>
      <div className="flex gap-2">
        <button className={secondaryClass} style={border} disabled={busy || loading} onClick={refreshDetails} type="button">Reload details</button>
        <button className={secondaryClass} style={border} disabled={busy} onClick={onClose} type="button">Close</button>
      </div>
    </div>
    {loading && <p role="status" className="text-sm" style={muted}>Loading review…</p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {data && <>
      <div className="space-y-2">
        <p className="text-sm font-semibold">Activity under review</p>
        <Activity transactions={data.transactions} walletName={walletName} />
        {data.transactions.length === 2 && <p className="text-xs" style={muted}>Both transfer legs will be resolved together.</p>}
        <p className="text-xs" style={muted}>{data.transactions[0]?.reviewReason === "AMBIGUOUS_TIMESTAMP"
          ? "The transaction time overlaps or cannot be placed reliably relative to a balance snapshot."
          : "An existing entry may represent the same payment."}</p>
      </div>
      {!data.pending ? <p className="text-sm">This activity is no longer pending. Close and refresh the queue.</p> : <>
        {data.blockers.map(b => <p key={b.transactionId} className="text-xs text-amber-600">{walletName(b.walletId)}: {b.message}</p>)}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Possible matches</h4>
          <p className="text-xs" style={muted}>Matching amount, account and timing are clues, not proof. Compare records before choosing.</p>
          {!data.candidates.length && <p className="text-sm" style={muted}>No eligible accepted match found. You can leave this entry pending.</p>}
          {data.candidates.map(candidate => <label key={candidate.candidateId} className="flex cursor-pointer items-start gap-3 rounded-xl border p-2" style={{
            ...border, ...(selected === candidate.candidateId ? { borderColor: "var(--accent)" } : {})
          }}>
            <input className="mt-4" type="radio" name="reviewCandidate" value={candidate.candidateId} checked={selected === candidate.candidateId}
              disabled={unavailable} onChange={() => setSelected(candidate.candidateId)} />
            <div className="min-w-0 flex-1"><Activity transactions={candidate.transactions} walletName={walletName} /></div>
          </label>)}
          <p className="text-xs" style={muted}>Up to {data.candidateLimit} recent eligible candidate rows are searched.</p>
        </div>
        {blocked && <p className="text-xs text-amber-600">Resolve your previous unconfirmed transaction request first.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="cf-btn-primary text-xs disabled:opacity-60" disabled={unavailable || !data.canAccept}
            onClick={() => resolve("ACCEPT")}>{busy ? "Working…" : "Accept as separate"}</button>
          <button type="button" className={secondaryClass} style={border} disabled={unavailable || !selected}
            onClick={() => resolve("MARK_DUPLICATE")}>Mark as duplicate</button>
        </div>
      </>}
    </>}
  </div>;
}

export default function TransactionReviewPanel({ wallets }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [message, setMessage] = useState("");
  const busy = useDashboardStore(s => s.transactionMutationLoading);
  const pendingRequest = useDashboardStore(s => s.pendingTransaction);
  const history = useLedgerHistory({ reviewStatus: "NEEDS_REVIEW", page: open ? page : 1, limit: open ? 20 : 1 });
  const walletName = id => wallets.find(w => String(w._id) === String(id))?.accName || "Account (unavailable)";
  const total = history.data?.totalCount;

  return <section className="cf-card space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-base font-bold">Transaction review {total > 0 && <span className="ml-2 text-amber-600">({total} pending entries)</span>}</h2>
        <p className="text-xs" style={muted}>{total === 0 ? "No entries require attention." : "Check uncertain entries before they affect ledger calculations."}</p>
      </div>
      <button type="button" disabled={busy} onClick={() => { setOpen(v => !v); setPage(1); setSelectedId(null); }} className={secondaryClass} style={border}>
        {open ? "Hide review queue" : "Open review queue"}
      </button>
    </div>
    {message && <p role="status" className="text-sm text-emerald-600">{message}</p>}
    {history.error && <p role="alert" className="text-xs text-red-500">{history.error}</p>}
    {open && <>
      {history.loading && <p role="status" className="text-xs" style={muted}>Updating review queue…</p>}
      {history.data?.data.length === 0 && <p className="text-sm" style={muted}>No pending entries on this page.</p>}
      {history.data && groupLedgerEntries(history.data.data).map(({ key, tx, paired }) => <div key={key} className="flex flex-wrap items-center justify-between gap-3 border-b pb-2" style={border}>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold">{tx.description} · {formatPaise(tx.amountPaise)}</p>
          <p className="text-xs" style={muted}>{walletName(tx.walletId)} · {displayLedgerDate(tx)} · {paired ? "Transfer (2 legs)" : tx.type}</p>
        </div>
        <button className={secondaryClass} style={border} type="button" disabled={busy} onClick={() => { setSelectedId(tx._id); setMessage(""); }}>Review</button>
      </div>)}
      {selectedId && <ReviewDetails key={selectedId} transactionId={selectedId} walletName={walletName}
        busy={busy} blocked={Boolean(pendingRequest)} onClose={() => setSelectedId(null)}
        onResolved={text => { setSelectedId(null); setMessage(text); setPage(1); }} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={secondaryClass} style={border} disabled={page <= 1 || busy || history.loading} onClick={() => { setPage(p => p - 1); setSelectedId(null); }}>Previous</button>
        <span className="text-xs">Page {page} of {Math.max(1, history.data?.totalPages || 1)}</span>
        <button type="button" className={secondaryClass} style={border} disabled={page >= (history.data?.totalPages || 1) || busy || history.loading} onClick={() => { setPage(p => p + 1); setSelectedId(null); }}>Next</button>
      </div>
    </>}
  </section>;
}
