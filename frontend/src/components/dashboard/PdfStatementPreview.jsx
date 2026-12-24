export default function PdfStatementPreview({result}) {
    return <div className="rounded-lg border p-4 space-y-3" style={{borderColor:"var(--border-color)"}}>
        <div role="status">
            <h3 className="font-bold text-sm text-emerald-600">PDF text extracted</h3>
            <p className="text-xs" style={{color:"var(--text-muted)"}}>
                {result.textPageCount} of {result.pageCount} pages contain text · {result.lineCount} text lines · 0 transactions imported
            </p>
        </div>
        {result.textPageCount < result.pageCount && <p className="text-xs text-amber-600">Some pages have no extractable text. They may be blank or scanned; OCR is not supported.</p>}
        {result.complexLayout && <p className="text-xs text-amber-600">This PDF has complex text orientation. Preview order may be inaccurate.</p>}
        <p className="text-xs" style={{color:"var(--text-muted)"}}>{result.recognitionMessage || "No supported transaction layout matched. Text preview only; no transactions recognized."}</p>
        <div className="max-h-80 overflow-auto rounded-lg border p-3 text-xs space-y-1" style={{borderColor:"var(--border-color)",backgroundColor:"var(--bg-app)"}}>
            {result.previewLines.map((line,index) => <div key={index} className="flex gap-3">
                <span className="shrink-0" style={{color:"var(--text-muted)"}}>p.{line.page}</span>
                <span className="whitespace-pre-wrap break-all">{line.text}</span>
            </div>)}
        </div>
        {result.truncated && <p className="text-xs" style={{color:"var(--text-muted)"}}>Showing up to 40 lines, with at most 500 characters per line.</p>}
    </div>;
}
