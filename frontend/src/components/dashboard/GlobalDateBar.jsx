import {useState} from "react";
import {useDashboardStore} from "../../store/useDashboardStore.js";
import {analyticsBounds,allowedGranularities} from "../../utils/analytics.js";

const presets=[["this-week","This week"],["this-month","This month"],["last-month","Last month"],["last-30","Last 30 days"],["last-90","Last 90 days"],["this-year","This year"],["all","All time"]];
export default function GlobalDateBar({wallets,walletId,onWalletChange,granularity,onGranularityChange,onRefresh,loading}){
    const range=useDashboardStore(s=>s.dateRange);
    const setPreset=useDashboardStore(s=>s.setPreset);
    const setCustom=useDashboardStore(s=>s.setCustomDates);
    const [start,setStart]=useState(range.startDate||"");
    const [end,setEnd]=useState(range.endDate||"");
    const [error,setError]=useState("");
    const [custom,setCustomOpen]=useState(false);
    const bounds=analyticsBounds(range);
    const units=allowedGranularities(bounds);
    function apply(event){
        event.preventDefault();
        try{analyticsBounds({preset:"custom",startDate:start,endDate:end});setError("");setCustom(start,end);onGranularityChange("auto");setCustomOpen(false);}
        catch(err){setError(err.message);}
    }
    return <section aria-label="Activity filters" className="cf-a-filter">
      <label>Period<select aria-label="Date period" value={range.preset} onChange={e=>{if(e.target.value==="custom"){setCustomOpen(true);return;}setPreset(e.target.value);onGranularityChange("auto");setError("");setCustomOpen(false);}}>
        {presets.map(([id,label])=><option value={id} key={id}>{label}</option>)}<option value="custom">Custom range</option>
      </select></label>
      <label>Account<select aria-label="Filter account" value={walletId} onChange={e=>onWalletChange(e.target.value)}><option value="">All accounts</option>{wallets.map(w=><option key={w._id} value={w._id}>{w.accName}{w.isActive===false?" (archived)":""}</option>)}</select></label>
      <label>Interval<select aria-label="Trend interval" value={units.includes(granularity)?granularity:"auto"} onChange={e=>onGranularityChange(e.target.value)}><option value="auto">Automatic</option>{units.map(unit=><option key={unit} value={unit}>{unit==="day"?"Daily":unit==="week"?"Weekly":unit==="month"?"Monthly":"Yearly"}</option>)}</select></label>
      <button type="button" aria-expanded={custom} onClick={()=>setCustomOpen(v=>!v)}>Custom dates</button>
      <button type="button" disabled={loading} onClick={onRefresh}>{loading?"Updating…":"↻ Refresh"}</button>
      <span className="cf-a-filter-date">{bounds.start?bounds.start+" — "+bounds.end:"All recorded dates"} · IST</span>
      {custom&&<form onSubmit={apply} className="cf-a-custom-form" style={{width:"100%"}}>
        <label>From<input required type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
        <label>Through (inclusive)<input required type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label>
        <button type="submit">Apply dates</button>
        {error&&<span role="alert" style={{color:"var(--a-accent)",fontSize:"11px"}}>{error}</span>}
      </form>}
    </section>;
}
