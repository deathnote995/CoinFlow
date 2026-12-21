import { useState } from "react";
import { Link } from "react-router-dom";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { isValidAmount, LIQUID_TYPES, formatPaise } from "../../utils/ledger.js";

const EMPTY = { walletId: "", toWalletId: "", type: "expense", amount: "", description: "", category: "", merchant: "", when: "now", date: "" };
const style = { backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" };
const inputClass = "w-full rounded-lg border px-3 py-2 text-sm";
const Field = ({ label, children }) => <label className="block space-y-1"><span className="text-xs font-medium">{label}</span>{children}</label>;

export default function LedgerEntryForm({ kind, onClose, onSaved }) {
  const wallets = useDashboardStore(s => s.wallets);
  const pending = useDashboardStore(s => s.pendingTransaction);
  const busy = useDashboardStore(s => s.transactionMutationLoading);
  const submit = useDashboardStore(s => s.submitLedgerEntry);
  const discard = useDashboardStore(s => s.discardPendingTransaction);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const change = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const transfer = kind === "transfer";
  const active = wallets.filter(w => w.isActive !== false);
  const manualWallets = active.filter(w => LIQUID_TYPES.includes(w.accType) || (w.accType === "CreditCard" && form.type !== "income"));
  const sourceWallets = transfer ? active.filter(w => LIQUID_TYPES.includes(w.accType)) : manualWallets;
  const destinations = active.filter(w => w._id !== form.walletId && (LIQUID_TYPES.includes(w.accType) || w.accType === "CreditCard"));
  const walletOptions = list => list.map(w => <option key={w._id} value={w._id}>{w.accName}{w.accountLast4 ? " · " + w.accountLast4 : ""}</option>);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    try {
      let entry;
      if (!pending) {
        if (!sourceWallets.some(w => w._id === form.walletId)) throw new Error("Choose a valid account.");
        if (transfer && !destinations.some(w => w._id === form.toWalletId)) throw new Error("Choose a different destination account.");
        if (!isValidAmount(form.amount)) throw new Error("Enter a positive amount with at most two decimal places.");
        if (!form.description.trim()) throw new Error("Enter a description.");
        const date = form.when === "now" ? new Date() : new Date(form.date);
        if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now()) throw new Error("Choose a valid date that is not in the future.");
        if (!globalThis.crypto?.randomUUID) throw new Error("CoinFlow requires HTTPS (or localhost) to record transactions safely.");
        const common = { amount: form.amount, description: form.description.trim(), date: date.toISOString(), sourceRecordId: crypto.randomUUID() };
        entry = transfer
          ? { kind: "transfer", payload: { ...common, fromWalletId: form.walletId, toWalletId: form.toWalletId } }
          : { kind: "manual", payload: { ...common, walletId: form.walletId, type: form.type,
              direction: form.type === "expense" ? "DEBIT" : "CREDIT",
              ...(form.category.trim() ? { category: form.category.trim() } : {}),
              ...(form.merchant.trim() ? { merchant: form.merchant.trim() } : {}) } };
      }
      const response = await submit(entry);
      if (!response) return;
      const { result, refreshed } = response;
      onSaved((result.duplicate ? "Previously recorded request found — no new entry created."
        : result.needsReview ? "Recorded for review; confirmed balance may remain unchanged."
        : "Recorded successfully.") + (refreshed ? "" : " Balance refresh failed; use Refresh to retry."));
      setForm(EMPTY);
      onClose();
    } catch (err) {
      setError(err.status === 409 ? err.message + " Check history before starting another request." : err.message || "Unable to record transaction.");
    }
  }

  return (
    <form onSubmit={save} className="cf-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{pending ? "Unconfirmed request" : transfer ? "Record a transfer" : "Record a transaction"}</h2>
        <button type="button" onClick={onClose} disabled={busy} className="text-xs font-semibold">Close</button>
      </div>
      {pending ? (
        <div className="space-y-3">
          <p className="text-sm text-amber-600">The server may have saved this request. Retry sends the exact same data and request ID, not a second payment.</p>
          <p className="text-sm font-semibold">{pending.payload.description} · ₹{pending.payload.amount}</p>
          <p className="break-all text-xs" style={{ color: "var(--text-muted)" }}>Request ID: {pending.payload.sourceRecordId}</p>
          <button type="button" disabled={busy} onClick={() => {
            if (window.confirm("Discard this retry? It may already have been saved. Check transaction history before recording it again.")) {
              discard(); setError(""); onClose();
            }
          }} className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: "var(--border-color)" }}>Discard retry</button>
        </div>
      ) : (
        <>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>This records money already moved outside CoinFlow. It does not initiate a payment.</p>
          {!sourceWallets.length && <p className="text-sm">No eligible accounts. <Link to="/wallets" style={{ color: "var(--accent)" }}>Manage accounts</Link>.</p>}
          <fieldset disabled={busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!transfer && <Field label="Transaction type"><select style={style} className={inputClass} value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value, walletId: "" }))}><option value="expense">Expense</option><option value="income">Income</option><option value="refund">Refund</option></select></Field>}
            <Field label={transfer ? "From account" : "Account"}>
              <select required value={form.walletId} onChange={e => setForm(p => ({ ...p, walletId: e.target.value, toWalletId: "" }))} className={inputClass} style={style}><option value="">Choose an account</option>{walletOptions(sourceWallets)}</select>
            </Field>
            {transfer && <Field label="To account"><select required value={form.toWalletId} onChange={e => change("toWalletId", e.target.value)} className={inputClass} style={style}><option value="">Choose destination</option>{walletOptions(destinations)}</select></Field>}
            <Field label="Amount (₹)"><input required inputMode="decimal" maxLength={18} value={form.amount} onChange={e => change("amount", e.target.value)} className={inputClass} style={style} placeholder="500.00" /></Field>
            <Field label="Description"><input required maxLength={500} value={form.description} onChange={e => change("description", e.target.value)} className={inputClass} style={style} placeholder={transfer ? "ATM withdrawal / card bill" : "Groceries"} /></Field>
            {!transfer && <>
              <Field label="Category (optional)"><input maxLength={100} value={form.category} onChange={e => change("category", e.target.value)} className={inputClass} style={style} placeholder="Auto-categorize" /></Field>
              <Field label="Merchant (optional)"><input maxLength={150} value={form.merchant} onChange={e => change("merchant", e.target.value)} className={inputClass} style={style} /></Field>
            </>}
            <Field label="Transaction time"><select value={form.when} onChange={e => change("when", e.target.value)} className={inputClass} style={style}><option value="now">Now (time of submission)</option><option value="historical">Past date and time</option></select></Field>
            {form.when === "historical" && <Field label="Date and time (device local time)"><input required type="datetime-local" step="1" value={form.date} onChange={e => change("date", e.target.value)} className={inputClass} style={style} /></Field>}
          </fieldset>
          {form.walletId && <p className="text-xs" style={{ color: "var(--text-muted)" }}>Recorded account balance: {formatPaise(active.find(w => w._id === form.walletId)?.curBalancePaise)}. Past entries may not change a newer balance snapshot.</p>}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <button type="submit" disabled={busy || (!pending && !sourceWallets.length)} className="cf-btn-primary w-full text-sm disabled:opacity-60">{busy ? "Recording…" : pending ? "Retry original request" : transfer ? "Record transfer" : "Record transaction"}</button>
    </form>
  );
}
