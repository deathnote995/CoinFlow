import {useState} from "react";
import {useDashboardStore} from "../../store/useDashboardStore.js";
import {analyticsBounds,allowedGranularities} from "../../utils/analytics.js";

const presets=[
    ["this-week","This week"],["this-month","This month"],["last-month","Last month"],
    ["last-30","Last 30 days"],["last-90","Last 90 days"],["this-year","This year"],["all","All time"]
];
const control={backgroundColor:"var(--bg-app)",borderColor:"var(--border-color)",color:"var(--text-main)"};
export default function GlobalDateBar({wallets,walletId,onWalletChange,granularity,onGranularityChange,onRefresh,loading}){
    const range=useDashboardStore(s=>s.dateRange);
    const setPreset=useDashboardStore(s=>s.setPreset);
    const setCustom=useDashboardStore(s=>s.setCustomDates);
    const [start,setStart]=useState(range.startDate||"");
    const [end,setEnd]=useState(range.endDate||"");
    const [error,setError]=useState("");
    const bounds=analyticsBounds(range);
    const units=allowedGranularities(bounds);
    function apply(event){
        event.preventDefault();
        try{
            analyticsBounds({preset:"custom",startDate:start,endDate:end});
            setError("");setCustom(start,end);onGranularityChange("auto");
        }catch(err){setError(err.message);}
    }
    return <section className="cf-card space-y-4" aria-label="Activity filters">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-base font-bold">Activity filters</h2><p className="mt-1 text-xs" style={{color:"var(--text-muted)"}}>{bounds.start?bounds.start+" to "+bounds.end+" (IST)":"All recorded dates (IST)"}</p></div>
            <button type="button" disabled={loading} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50" style={control} onClick={onRefresh}>{loading?"Updating…":"Refresh"}</button>
        </div>
        <div className="flex flex-wrap gap-2">
            {presets.map(([id,label])=><button type="button" key={id} aria-pressed={range.preset===id}
                className="rounded-lg border px-3 py-2 text-xs font-semibold" style={range.preset===id?{background:"var(--accent)",borderColor:"var(--accent)",color:"var(--accent-text)"}:control}
                onClick={()=>{setPreset(id);onGranularityChange("auto");setError("");}}>{label}</button>)}
        </div>
        <form onSubmit={apply} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3">
            <label className="min-w-0 text-xs font-medium">From date<input type="date" value={start} onChange={e=>setStart(e.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border p-2 text-xs" style={control}/></label>
            <label className="min-w-0 text-xs font-medium">To date (inclusive)<input type="date" value={end} onChange={e=>setEnd(e.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border p-2 text-xs" style={control}/></label>
            <button type="submit" className="cf-btn-primary text-xs col-span-2 sm:col-span-1">Apply custom dates</button>
        </form>
        {error&&<p role="alert" className="text-xs text-red-500">{error}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
            <label className="min-w-0 text-xs font-medium">Account<select className="mt-1 block w-full rounded-lg border p-2 text-xs" style={control} value={walletId} onChange={e=>onWalletChange(e.target.value)}><option value="">All accounts</option>{wallets.map(w=><option key={w._id} value={w._id}>{w.accName}{w.isActive===false?" (archived)":""}</option>)}</select></label>
            <label className="text-xs font-medium">Trend interval<select className="mt-1 block w-full rounded-lg border p-2 text-xs" style={control} value={units.includes(granularity)?granularity:"auto"} onChange={e=>onGranularityChange(e.target.value)}><option value="auto">Automatic</option>{units.map(unit=><option key={unit} value={unit}>{unit==="day"?"Daily":unit==="week"?"Weekly (Monday)":unit==="month"?"Monthly":"Yearly"}</option>)}</select></label>
        </div>
    </section>;
}
