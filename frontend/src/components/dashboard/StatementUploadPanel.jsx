import { useEffect, useRef, useState } from "react";
import StatementPreview from "./StatementPreview.jsx";
import { inspectStatement, previewStatement, validateStatementFile } from "../../services/statementUploadApi.js";

export default function StatementUploadPanel() {
    const fileRef = useRef(null);
    const request = useRef(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [selection, setSelection] = useState(null);
    const [error, setError] = useState("");
    const [result, setResult] = useState(null);
    useEffect(() => () => {
        const controller = request.current;
        request.current = null;
        controller?.abort();
    }, []);

    function reset() {
        setSelection(null);
        if (fileRef.current) fileRef.current.value = "";
    }
    function select(event) {
        setError(""); setResult(null);
        try {
            const file = event.target.files?.[0];
            if (!file) { setSelection(null); return; }
            const format = validateStatementFile(file);
            setSelection({ format, sizeBytes: file.size });
        } catch (err) { reset(); setError(err.message); }
    }
    function cancel() {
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
        setBusy(true); setError(""); setResult(null);
        try {
            const response = await (validateStatementFile(file) === "pdf" ? inspectStatement : previewStatement)(file, controller.signal);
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
                <p className="text-xs" style={{color:"var(--text-muted)"}}>Preview supported CSV and XLSX statements. Nothing is imported yet.</p>
            </div>
            <button type="button" className="rounded-lg border px-3 py-2 text-xs font-semibold" style={{borderColor:"var(--border-color)"}}
                onClick={() => { if (open) cancel(); setOpen(v => !v); }}>{open ? "Close" : "Check statement"}</button>
        </div>
        {open && <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1 text-sm">
                <span className="font-semibold">Statement file (CSV, XLSX or PDF · up to 5 MiB)</span>
                <input ref={fileRef} type="file" accept=".csv,.xlsx,.pdf" disabled={busy} onChange={select}
                    className="block w-full rounded-lg border p-3 text-xs" style={{borderColor:"var(--border-color)"}} />
            </label>
            {selection && <p className="text-xs" style={{color:"var(--text-muted)"}}>{selection.format.toUpperCase()} · {(selection.sizeBytes / 1024).toFixed(1)} KiB</p>}
            <p className="text-xs" style={{color:"var(--text-muted)"}}>CSV/XLSX: use Date, Description, Debit and Credit columns (or Amount and Direction). Dates use YYYY-MM-DD or Indian DD/MM/YYYY; workbook must contain one visible sheet with values only. PDF: format check only.</p>
            <div className="flex flex-wrap gap-2">
                <button className="cf-btn-primary text-xs disabled:opacity-50" disabled={busy || !selection} type="submit">{busy ? "Processing…" : selection?.format === "pdf" ? "Check PDF format" : "Preview transactions"}</button>
                {(busy || selection) && <button type="button" className="rounded-lg border px-3 py-2 text-xs" style={{borderColor:"var(--border-color)"}} onClick={cancel}>Cancel</button>}
            </div>
            {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
            {result?.status === "PREVIEW_READY" ? <StatementPreview result={result} /> : result && <div role="status" className="rounded-lg border p-3" style={{borderColor:"var(--border-color)"}}>
                <p className="text-sm font-semibold text-emerald-600">Basic format check passed</p>
                <p className="text-xs" style={{color:"var(--text-muted)"}}>{result.format.toUpperCase()} detected. File contents have not been parsed or verified as bank data. 0 transactions imported.</p>
            </div>}
        </form>}
    </section>;
}
