import { useEffect, useState, useRef } from "react";
import AppSidebarShell from "../layout/AppSidebarShell";
import StatementUploadPanel from "../dashboard/StatementUploadPanel.jsx";
import TransactionReviewPanel from "../dashboard/TransactionReviewPanel.jsx";
import LedgerEntries from "../dashboard/LedgerEntries.jsx";
import LedgerEntryForm from "../dashboard/LedgerEntryForm.jsx";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { classifyAmbiguous } from "../../services/transactionApi.js";
import {useAutomaticClassification} from "../../hooks/useAutomaticClassification.js";
import { fetchWallets } from "../../services/walletApi.js";
import { useFinancialRefresh } from "../../hooks/useFinancialRefresh.js";
import { useLedgerHistory } from "../../hooks/useLedgerHistory.js";
import { makeDateFilters, TRANSACTION_TYPES, SOURCES } from "../../utils/ledger.js";

const EMPTY_FILTERS = { walletId: "", type: "", direction: "", source: "", reviewStatus: "", category: "", start: "", end: "" };
const style = { backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" };
const inputClass = "w-full rounded-lg border px-3 py-2 text-sm";
const Field = ({ label, children }) => <label className="space-y-1"><span className="block text-xs font-medium">{label}</span>{children}</label>;
const options = values => values.map(value => <option key={value} value={value}>{value}</option>);

export default function TransactionHistoryPage() {
  const wallets = useDashboardStore(s => s.wallets);
  const userId = useDashboardStore(s => s.currentUser?.id);
  const pending = useDashboardStore(s => s.pendingTransaction);
  const busy = useDashboardStore(s => s.transactionMutationLoading);
  const fetchSummary = useDashboardStore(s => s.fetchDashboardData);
  const [allWallets, setAllWallets] = useState([]);
  const [accountError, setAccountError] = useState("");
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState({});
  const [page, setPage] = useState(1);
  const [grouping,setGrouping]=useState("month");
  const [filterError, setFilterError] = useState("");
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState("");
  const classification=useAutomaticClassification();
  const [classificationBusy,setClassificationBusy]=useState(false);
  const [classificationError,setClassificationError]=useState("");
  const classificationLock=useRef(false);
  const [accountReload, setAccountReload] = useState(0);
  const history = useLedgerHistory({ ...applied, page, limit: 20 });
  useFinancialRefresh();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchWallets(true).then(response => {
      if (!response?.success || !Array.isArray(response.data)) throw new Error("Invalid accounts response.");
      if (active) { setAllWallets(response.data); setAccountError(""); }
    }).catch(() => { if (active) setAccountError("Archived account names could not be loaded."); });
    return () => { active = false; };
  }, [userId, accountReload]);

  useEffect(() => {
    if (!pending && !busy) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, busy]);

  const accounts = [...new Map([...allWallets, ...wallets].map(w => [w._id, w])).values()];
  const change = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  const apply = event => {
    event.preventDefault();
    try {
      const { start, end, ...rest } = draft;
      setApplied({ ...rest, category: rest.category.trim(), ...makeDateFilters(start, end) });
      setPage(1); setFilterError("");
    } catch (error) { setFilterError(error.message); }
  };
  const refresh = () => { history.refresh(); void fetchSummary({ force: true }); setAccountReload(n => n + 1); };
  async function classifyWithAi(){
    if(classificationLock.current)return;
    if(!window.confirm("Use your configured local Ollama model? Only sanitized narration cues (which may include names) are sent to the model on the backend machine. No financial amounts, dates or account IDs are sent. Inferred categories may be wrong; income and expense types are not guessed."))return;
    classificationLock.current=true;setClassificationBusy(true);setClassificationError("");setMessage("");
    try{
      let processed=0,updated=0,more=false;
      do{
        if(useDashboardStore.getState().currentUser?.id!==userId)return;
        const result=await classifyAmbiguous();
        if(useDashboardStore.getState().currentUser?.id!==userId)return;
        processed+=result.processed;updated+=result.updated;more=result.more;
        if(result.processed)useDashboardStore.setState(s=>({ledgerRevision:s.ledgerRevision+1}));
        setMessage("Local AI: "+updated+" categories inferred from "+processed+" entries scanned.");
      }while(more&&processed<40);
      setMessage("Local AI: "+updated+" categories inferred from "+processed+" entries scanned."+(more?" Run again to scan the next batch.":" Unclear entries remain unspecified."));
    }catch(error){setClassificationError(error.message||"Local AI classification failed.");}
    finally{classificationLock.current=false;setClassificationBusy(false);}
  }
  function unspecifiedOnly(){
    const next={...EMPTY_FILTERS,type:"unclassified",category:"General",reviewStatus:"ACCEPTED"};
    setDraft(next);setApplied({type:next.type,category:next.category,reviewStatus:next.reviewStatus});setPage(1);setFilterError("");
  }
  const receipt = history.data;
  const lastPage = Math.max(1, receipt?.totalPages || 1);

  return (
    <AppSidebarShell pageTitle="Transactions" pageSubtitle="Your financial ledger across all accounts">
      <div className="cf-card flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-bold">Transaction history</h2><p className="text-xs" style={{ color: "var(--text-muted)" }}>Record and review transactions from all your accounts.</p></div>
        <div className="flex flex-wrap gap-2">
          {classification.aiAvailable&&<button type="button" disabled={classificationBusy||classification.busy} onClick={classifyWithAi} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50" style={{borderColor:"var(--border-color)"}}>{classificationBusy?"Local AI running…":"Try local AI on unknowns"}</button>}
          <button type="button" onClick={unspecifiedOnly} className="rounded-lg border px-3 py-2 text-xs" style={{borderColor:"var(--border-color)"}}>Unspecified purpose</button>
          <button type="button" onClick={refresh} className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: "var(--border-color)" }}>Refresh</button>
          {!pending && <><button type="button" disabled={busy} onClick={() => { setForm("manual"); setMessage(""); }} className="cf-btn-primary text-xs">+ Add Transaction</button><button type="button" disabled={busy} onClick={() => { setForm("transfer"); setMessage(""); }} className="rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: "var(--border-color)" }}>Record Transfer</button></>}
          {pending && !form && <button type="button" onClick={() => setForm(pending.kind)} className="cf-btn-primary text-xs">Resolve unconfirmed request</button>}
        </div>
      </div>
      {classification.busy&&<p role="status" className="text-xs" style={{color:"var(--text-muted)"}}>Automatically classifying previously imported entries…</p>}
      {(classification.error||classification.more)&&<p role="status" className="text-xs text-amber-600">{classification.error||"More existing entries can be classified."} <button className="font-semibold underline" onClick={classification.retry}>Resume classification</button></p>}
      {classificationError && <p role="alert" className="text-sm text-red-500">{classificationError}</p>}
      {message && <p role="status" className="text-sm font-medium text-emerald-600">{message}</p>}
      {form && <LedgerEntryForm key={form} kind={form} onClose={() => setForm(null)} onSaved={setMessage} />}
      {pending && !form && <p role="alert" className="text-sm text-amber-600">A previous request is unconfirmed. Resolve it before adding another entry.</p>}
      <StatementUploadPanel key={userId || "anonymous"} />
      <TransactionReviewPanel wallets={accounts} />
      <form onSubmit={apply} className="cf-card space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="From date (IST)"><input type="date" value={draft.start} onChange={e => change("start", e.target.value)} className={inputClass} style={style} /></Field>
          <Field label="To date (IST, inclusive)"><input type="date" value={draft.end} onChange={e => change("end", e.target.value)} className={inputClass} style={style} /></Field>
          <Field label="Account"><select value={draft.walletId} onChange={e => change("walletId", e.target.value)} className={inputClass} style={style}><option value="">All accounts</option>{accounts.map(w => <option key={w._id} value={w._id}>{w.accName}{w.isActive === false ? " (archived)" : ""}</option>)}</select></Field>
          <Field label="Type"><select value={draft.type} onChange={e => change("type", e.target.value)} className={inputClass} style={style}><option value="">All types</option>{options(TRANSACTION_TYPES)}</select></Field>
          <Field label="Direction"><select value={draft.direction} onChange={e => change("direction", e.target.value)} className={inputClass} style={style}><option value="">All directions</option>{options(["DEBIT", "CREDIT"])}</select></Field>
          <Field label="Source"><select value={draft.source} onChange={e => change("source", e.target.value)} className={inputClass} style={style}><option value="">All sources</option>{options(SOURCES)}</select></Field>
          <Field label="Review status"><select value={draft.reviewStatus} onChange={e => change("reviewStatus", e.target.value)} className={inputClass} style={style}><option value="">All statuses</option>{options(["ACCEPTED", "NEEDS_REVIEW", "DUPLICATE"])}</select></Field>
          <Field label="Category"><input value={draft.category} maxLength={100} onChange={e => change("category", e.target.value)} placeholder="Exact category name" className={inputClass} style={style} /></Field>
        </div>
        {filterError && <p role="alert" className="text-sm text-red-500">{filterError}</p>}
        {accountError && <p role="status" className="text-xs text-amber-600">{accountError}</p>}
        <div className="flex gap-2"><button className="cf-btn-primary text-xs" type="submit">Apply filters</button><button className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: "var(--border-color)" }} type="button" onClick={() => { setDraft(EMPTY_FILTERS); setApplied({}); setPage(1); setFilterError(""); }}>Reset</button></div>
      </form>
      <section className="cf-card">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">{receipt ? receipt.totalCount + " ledger entries" : "Ledger entries"}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {history.loading && <span role="status" className="text-xs" style={{ color: "var(--text-muted)" }}>Updating…</span>}
            <label className="flex items-center gap-1.5 text-xs">Group by <select aria-label="Group ledger by" className="rounded-lg border px-2 py-1.5" style={style} value={grouping} onChange={e=>setGrouping(e.target.value)}><option value="month">Month & year</option><option value="year">Year</option></select></label>
          </div>
        </div>
        {history.error && <p role="alert" className="py-2 text-sm text-red-500">{history.error}{receipt ? " Showing previously loaded data." : ""}</p>}
        {receipt && <LedgerEntries entries={receipt.data} wallets={accounts} grouping={grouping} />}
        {receipt && <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button type="button" disabled={page <= 1 || history.loading} onClick={() => setPage(p => p - 1)} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-40" style={{ borderColor: "var(--border-color)" }}>Previous</button>
          <span className="text-xs">Page {page} of {lastPage} · groups may continue on the next page</span>
          <button type="button" disabled={page >= lastPage || history.loading} onClick={() => setPage(p => p + 1)} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-40" style={{ borderColor: "var(--border-color)" }}>Next</button>
        </div>}
      </section>
    </AppSidebarShell>
  );
}
