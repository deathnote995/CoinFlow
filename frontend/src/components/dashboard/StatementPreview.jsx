function rupees(paise) {
    if (paise === null || paise === undefined) return "—";
    const amount = BigInt(paise);
    const n = amount < 0n ? -amount : amount;
    return (amount < 0n ? "−" : "") + "₹" + (n / 100n).toLocaleString("en-IN") + "." + String(n % 100n).padStart(2,"0");
}
const muted = {color:"var(--text-muted)"};
const border = {borderColor:"var(--border-color)"};

export default function StatementPreview({result}) {
    const stats = [
        ["Rows found",result.rowCount], ["Valid rows",result.validRowCount], ["Invalid rows",result.invalidRowCount],
        ["Total debits",rupees(result.debitTotalPaise)], ["Total credits",rupees(result.creditTotalPaise)]
    ];
    return <div className="space-y-4 rounded-xl border p-3 sm:p-4" style={border}>
        <div>
            <h3 className="text-sm font-bold">Statement preview</h3>
            <p className="mt-1 text-xs" style={muted}>{result.adapter === "SBI_STYLE_V1" ? "SBI-style statement layout" : result.adapter.startsWith("BANK_")?"Recognized bank table":"Generic INR table"} · not verified against the bank. Account selection is required before import. Review the source rows before confirming the import.</p>
        </div>
        {result.bankHint && <div className="rounded-lg border p-2 text-xs" style={border}>
            {result.bankHint ? "Institution hint: "+result.bankHint : "Institution not confirmed"}{result.accountLast4 ? " · Account ending •••• "+result.accountLast4 : " · Account not identified"}
        </div>}
        {result.importBlockedReason && <p role="alert" className="rounded-lg border border-red-500/40 p-3 text-xs font-medium text-red-500">{result.importBlockedReason}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {stats.map(([label,value]) => <div key={label} className="rounded-lg border p-2" style={border}>
                <p className="text-xs" style={muted}>{label}</p>
                <p className="break-words text-sm font-bold">{value}</p>
            </div>)}
        </div>
        <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
                <thead><tr className="border-b" style={border}>
                    {["Row","Date (IST)","Description","Debit","Credit","Reported balance"].map(label => <th key={label} scope="col" className="p-2">{label}</th>)}
                </tr></thead>
                <tbody>
                    {result.previewRows.map(row => <tr key={row.rowNumber} className="border-b" style={border}>
                        <td className="p-2" style={muted}>{row.rowNumber}</td>
                        <td className="whitespace-nowrap p-2">{row.date}</td>
                        <td className="min-w-40 whitespace-pre-wrap break-words p-2">{row.description}</td>
                        <td className="whitespace-nowrap p-2 text-red-500">{row.direction==="DEBIT"?rupees(row.amountPaise):"—"}</td>
                        <td className="whitespace-nowrap p-2 text-emerald-600">{row.direction==="CREDIT"?rupees(row.amountPaise):"—"}</td>
                        <td className="whitespace-nowrap p-2">{rupees(row.balancePaise)}</td>
                    </tr>)}
                </tbody>
            </table>
        </div>
        {!result.previewRows.length && <p className="text-xs" style={muted}>No valid transaction rows.</p>}
        {result.previewTruncated && <p className="text-xs" style={muted}>Showing the first {result.previewRows.length} valid rows. Totals cover all valid rows in the file.</p>}
        {result.invalidRowCount > 0 && <div className="space-y-2 rounded-lg border border-amber-500/40 p-3">
            <p className="text-sm font-semibold text-amber-600">Fix {result.invalidRowCount} invalid {result.invalidRowCount===1?"row":"rows"} before import.</p>
            <ul className="space-y-1 text-xs">{result.errors.map(error => <li key={error.rowNumber}>Row {error.rowNumber}: {error.message}</li>)}</ul>
            {result.errorsTruncated && <p className="text-xs" style={muted}>Only the first 25 errors are displayed.</p>}
        </div>}
        <p className="text-xs" style={muted}>Debits and credits are bank movements, not necessarily expenses and income. Reported balances are shown as supplied; the import uses a closing balance only when the sequence reconciles.</p>
    </div>;
}
