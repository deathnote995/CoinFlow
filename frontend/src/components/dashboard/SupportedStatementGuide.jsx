import {SUPPORTED_PDF_TEMPLATES} from "../../utils/statementSupport.js";

export default function SupportedStatementGuide(){
    return <details className="rounded-lg border p-3" style={{borderColor:"var(--border-color)",background:"var(--bg-surface)"}}>
        <summary className="cursor-pointer text-xs font-semibold" style={{color:"var(--accent)"}}>Supported statements & file requirements</summary>
        <div className="mt-3 space-y-4 text-xs">
            <p style={{color:"var(--text-muted)"}}>Choose an original bank export. PDF compatibility applies to the tested layouts below, not every statement ever issued by these banks.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SUPPORTED_PDF_TEMPLATES.map(({bank,layout,note})=><div key={bank} className="rounded-lg border p-2.5 space-y-1" style={{borderColor:"var(--border-color)"}}>
                    <p className="font-semibold">{bank}</p><p style={{color:"var(--text-muted)"}}>{layout}</p>
                    {note&&<p className="text-amber-600 dark:text-amber-400">{note}</p>}
                </div>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <div><p className="font-semibold">CSV / XLSX from any bank</p><p className="mt-1" style={{color:"var(--text-muted)"}}>Use Date, Description, Debit, Credit or Date, Description, Amount, Direction. Dates: YYYY-MM-DD or DD/MM/YYYY. XLSX: one visible values-only worksheet.</p></div>
                <div><p className="font-semibold">PDF requirements</p><p className="mt-1" style={{color:"var(--text-muted)"}}>Selectable text, INR bank account statement, up to 50 pages. Password-protected PDFs can be opened using the document password.</p></div>
            </div>
            <p style={{color:"var(--text-muted)"}}>Each file: up to 5 MiB and 2,000 transaction rows. Scanned PDFs, screenshots, CAS, credit-card and investment statements are not supported by this importer. Untested PDF layouts may only show extracted text. Canara, Bank of Baroda and Kotak PDF layouts have not been validated; use the structured CSV/XLSX format if available.</p>
            <p className="font-medium">If a statement is unsupported or does not reconcile, no transactions are written automatically. Review the preview before confirming.</p>
        </div>
    </details>;
}
