import { useEffect, useRef, useState } from "react";
import StatementPreview from "./StatementPreview.jsx";
import PdfStatementPreview from "./PdfStatementPreview.jsx";
import { previewPdfStatement, previewStatement, validateStatementFile, importStatement } from "../../services/statementUploadApi.js";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import StatementAccountConfirmation from "./StatementAccountConfirmation.jsx";

export default function StatementUploadPanel() {
    const fileRef = useRef(null);
    const request = useRef(null);
    const passwordRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [selection, setSelection] = useState(null);
    const [error, setError] = useState("");
    const [result, setResult] = useState(null);
    const [confirmedSelection, setConfirmedSelection] = useState(null);
    const [receipt,setReceipt]=useState(null);
    const [importBusy,setImportBusy]=useState(false);
    const [uncertain,setUncertain]=useState(false);
    const userId=useDashboardStore(s=>s.currentUser?.id);
    async function commit(){
        if(request.current||!confirmedSelection||!result?.importId||receipt) return;
        const controller=new AbortController();
        request.current=controller;setImportBusy(true);setError("");
        try{
            const saved=await importStatement(result.importId,confirmedSelection,controller.signal);
            if(request.current!==controller||useDashboardStore.getState().currentUser?.id!==userId) return;
            setReceipt(saved);setUncertain(false);
            useDashboardStore.setState(s=>({ledgerRevision:s.ledgerRevision+1}));
            void useDashboardStore.getState().fetchDashboardData({force:true});
        }catch(err){
            if(request.current===controller) {
                setError(err.message||"Unable to confirm import. Retry the same import.");
                setUncertain(!err.status||err.status>=500||err.status===409);
            }
        }finally{
            if(request.current===controller){request.current=null;setImportBusy(false);}
        }
    }
    useEffect(() => () => {
        const controller = request.current;
        request.current = null;
        controller?.abort();
    }, []);

    function reset() {
        setSelection(null);
        if (passwordRef.current) passwordRef.current.value = "";
        if (fileRef.current) fileRef.current.value = "";
    }
    function select(event) {
        setError(""); setResult(null); setConfirmedSelection(null); setReceipt(null); setUncertain(false);
        if (passwordRef.current) passwordRef.current.value = "";
        try {
            const file = event.target.files?.[0];
            if (!file) { setSelection(null); return; }
            const format = validateStatementFile(file);
            setSelection({ format, sizeBytes: file.size });
        } catch (err) { reset(); setError(err.message); }
    }
    function cancel() {
        if(importBusy) return;
        setReceipt(null);setUncertain(false);
        setConfirmedSelection(null);
        const controller = request.current;
        request.current = null;
        controller?.abort();
        setBusy(false); reset(); setResult(null); setError("");
    }
    async function submit(event) {
        event.preventDefault();
        if (request.current) return;
        const file = fileRef.current?.files?.[0];
        if (!file) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true); setError(""); setResult(null); setConfirmedSelection(null); setReceipt(null); setUncertain(false);
        try {
            let pending;
            if (validateStatementFile(file) === "pdf") {
                pending = previewPdfStatement(file, passwordRef.current?.value ?? "", controller.signal);
                if (passwordRef.current) passwordRef.current.value = "";
            } else pending = previewStatement(file, controller.signal);
            const response = await pending;
            if (request.current === controller) { setResult(response); reset(); }
        } catch (err) {
            if (request.current === controller) setError(err.name === "TimeoutError"
                ? "Upload timed out. Try again with a reliable connection." : err.message || "Unable to inspect statement.");
        } finally {
            if (request.current === controller) {
                request.current = null; setBusy(false);
            }
        }
    }

    return <section className="cf-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <h2 className="text-base font-bold">Bank statement</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>Import CSV, XLSX and supported PDF bank statements into your financial accounts.</p>
            </div>
            <button type="button" className="rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: "var(--border-color)" }}
                disabled={importBusy} onClick={() => { if (open) cancel(); setOpen(v => !v); }}>{open ? "Close" : "Import statement"}</button>
        </div>
        {open && <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1 text-sm">
                <span className="font-semibold">Statement file (CSV, XLSX or PDF · up to 5 MiB)</span>
                <input ref={fileRef} type="file" accept=".csv,.xlsx,.pdf" disabled={busy||importBusy} onChange={select}
                    className="block w-full rounded-lg border p-3 text-xs" style={{ borderColor: "var(--border-color)" }} />
            </label>
            {selection && <p className="text-xs" style={{ color: "var(--text-muted)" }}>{selection.format.toUpperCase()} · {(selection.sizeBytes / 1024).toFixed(1)} KiB</p>}
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>CSV/XLSX: use Date, Description, Debit and Credit columns (or Amount and Direction). Dates use YYYY-MM-DD or Indian DD/MM/YYYY; workbook must contain one visible sheet with values only. Recognized PDF templates: SBI, PNB ONE, Axis, HDFC, ICICI, UCO and Union Bank. Other layouts may show text only. Scanned documents require a text-based PDF or CSV/XLSX export.</p>
            {selection?.format === "pdf" && <label className="block space-y-1 text-sm">
                <span className="font-semibold">PDF document password (if required)</span>
                <input ref={passwordRef} type="password" autoComplete="off" maxLength={256} disabled={busy}
                    className="block w-full rounded-lg border px-3 py-2 text-sm" style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)" }} />
                <span className="block text-xs" style={{ color: "var(--text-muted)" }}>Leave blank for an unencrypted PDF. Do not enter your CoinFlow or bank login password.</span>
            </label>}
            <div className="flex flex-wrap gap-2">
                <button className="cf-btn-primary text-xs disabled:opacity-50" disabled={busy || importBusy || !selection} type="submit">{busy ? "Processing…" : "Preview statement"}</button>
                {(busy || selection) && <button type="button" className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: "var(--border-color)" }} onClick={cancel}>Cancel</button>}
            </div>
            {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
            {/* {result?.status === "PREVIEW_READY" ? <StatementPreview result={result} /> : result?.status === "PDF_TEXT_READY" ? <PdfStatementPreview result={result} /> : null} */}
            {result?.status === "PREVIEW_READY" && (

                <>

                    <StatementPreview result={result} />

                    {!result.importBlockedReason && result.validRowCount > 0 &&
                        result.invalidRowCount === 0 &&
                        result.accountDiscovery && (

                            <StatementAccountConfirmation

                                discovery={result.accountDiscovery}

                                confirmedSelection={confirmedSelection}
                                disabled={importBusy||Boolean(receipt)||uncertain}

                                onConfirm={setConfirmedSelection}

                                onReset={() =>
                                    setConfirmedSelection(null)
                                }

                            />

                        )}
                    {result.closingBalance&&<p className="text-xs" style={{color:"var(--text-muted)"}}>Reconciled historical closing ledger balance: ₹{(result.closingBalance.amountPaise/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}. This is not the bank's current available balance.</p>}
                    {!result.importBlockedReason&&confirmedSelection&&result.importId&&!receipt&&<button type="button" disabled={importBusy}
                        onClick={commit} className="cf-btn-primary text-sm disabled:opacity-50">
                        {importBusy?"Importing…":uncertain?"Retry same import":`Import all ${result.validRowCount} transactions`}
                    </button>}
                    {receipt&&<div role="status" className="rounded-lg border border-emerald-500/40 p-3 space-y-1">
                        <p className="font-semibold text-emerald-600">Import complete</p>
                        <p className="text-sm">Added {receipt.summary.inserted} · Accepted {receipt.summary.accepted} · Needs review {receipt.summary.needsReview} · Already imported {receipt.summary.duplicates}</p>
                        <p className="text-xs">Wallet and history refreshed. Review flagged transactions in the review queue.</p>
                    </div>}
                </>

            )}

            {result?.status === "PDF_TEXT_READY" && (

                <PdfStatementPreview result={result} />

            )}
        </form>}
    </section>;
}
