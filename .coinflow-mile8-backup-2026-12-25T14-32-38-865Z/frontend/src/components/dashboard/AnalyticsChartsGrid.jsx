import {useState} from "react";
import {Link} from "react-router-dom";
import {completeTrend,formatExactPaise,percentOf,periodLabel} from "../../utils/analytics.js";

const series=[
    {key:"incomePaise",label:"Income",color:"#16a34a"},
    {key:"expensePaise",label:"Expense",color:"#ea580c"},
    {key:"refundPaise",label:"Refund",color:"#0284c7"}
];
const muted={color:"var(--text-muted)"};
const cardBorder={borderColor:"var(--border-color)"};
function TrendChart({trend,bounds,unit}){
    const {rows,sparse}=completeTrend(trend,bounds,unit);
    const [page,setPage]=useState(null);
    const pageSize=10;
    const pages=Math.max(1,Math.ceil(rows.length/pageSize));
    const current=Math.min(page??pages-1,pages-1);
    const visible=rows.slice(current*pageSize,(current+1)*pageSize);
    const max=rows.reduce((high,row)=>series.reduce((m,s)=>BigInt(row[s.key])>m?BigInt(row[s.key]):m,high),0n);
    return <section className="cf-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="font-bold">Income, expenses & refunds</h3><p className="mt-1 text-xs" style={muted}>{({day:"Daily",week:"Weekly · Monday start",month:"Monthly",year:"Yearly"})[unit]} · Accepted classified entries</p></div>
            <div className="flex flex-wrap gap-3 text-xs">{series.map(s=><span className="flex items-center gap-1.5" key={s.key}><span className="h-2.5 w-2.5 rounded-sm" style={{background:s.color}}/>{s.label}</span>)}</div>
        </div>
        {max===0n?<p className="rounded-lg py-12 text-center text-sm" style={{...muted,backgroundColor:"var(--bg-subtle)"}}>No classified financial activity for this selection.</p>:<>
            <div className="overflow-x-auto">
                <div className="flex min-w-[480px] gap-2">
                    <div className="flex h-[210px] max-w-[9rem] shrink-0 flex-col justify-between pr-1 text-right text-[10px] tabular-nums" style={muted}>
                        <span>{formatExactPaise(max.toString())}</span>
                        <span>{formatExactPaise((max/2n).toString())}</span><span>₹0</span>
                    </div>
                    <div className="relative flex min-w-0 flex-1 flex-col">
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-[210px]"><div className="absolute inset-x-0 top-0 border-t" style={cardBorder}/><div className="absolute inset-x-0 top-1/2 border-t border-dashed" style={cardBorder}/><div className="absolute inset-x-0 bottom-0 border-t" style={cardBorder}/></div>
                        <div className="relative grid min-w-0 gap-1" style={{gridTemplateColumns:"repeat("+visible.length+",minmax(0,1fr))"}}>
                            {visible.map(row=><div key={row.period} className="min-w-0">
                                <div className="flex h-[210px] items-end justify-center gap-[3px]" aria-label={periodLabel(row.period,unit)}>
                                    {series.map(s=><div key={s.key} role="img" aria-label={s.label+": "+formatExactPaise(row[s.key])} title={s.label+": "+formatExactPaise(row[s.key])} className="w-full max-w-5 rounded-t-sm" style={{background:s.color,height:BigInt(row[s.key])===0n?"0":Math.max(1,percentOf(row[s.key],max.toString())*2.1)+"px"}}/>)}
                                </div>
                                <p className="mt-2 text-center text-[10px] leading-4" style={muted}>{periodLabel(row.period,unit)}</p>
                            </div>)}
                        </div>
                    </div>
                </div>
            </div>
            {sparse&&<p className="text-xs" style={muted}>Long date span: only periods containing classified transactions are shown.</p>}
            {pages>1&&<div className="flex items-center justify-between gap-2 text-xs">
                <button type="button" disabled={current===0} className="rounded-lg border px-3 py-2 disabled:opacity-40" style={cardBorder} onClick={()=>setPage(current-1)}>Earlier</button>
                <span style={muted}>Periods {current*pageSize+1}–{Math.min((current+1)*pageSize,rows.length)} of {rows.length}</span>
                <button type="button" disabled={current===pages-1} className="rounded-lg border px-3 py-2 disabled:opacity-40" style={cardBorder} onClick={()=>setPage(current+1)}>Later</button>
            </div>}
            <details className="rounded-lg border p-3" style={cardBorder}>
                <summary className="cursor-pointer text-xs font-semibold">View exact amounts for displayed periods</summary>
                <div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs tabular-nums"><thead><tr style={muted}><th className="pb-2 pr-3">Period</th>{series.map(s=><th className="pb-2 pr-3" key={s.key}>{s.label}</th>)}</tr></thead><tbody>{visible.map(row=><tr className="border-t" style={cardBorder} key={row.period}><th scope="row" className="py-2 pr-3 font-normal">{periodLabel(row.period,unit)}</th>{series.map(s=><td className="py-2 pr-3" key={s.key}>{formatExactPaise(row[s.key])}</td>)}</tr>)}</tbody></table></div>
            </details>
        </>}
    </section>;
}
function Breakdown({title,rows,total,other,label,otherLabel,color}){
    const items=rows.map(row=>({...row,label:label(row.id)}));
    if(BigInt(other)>0n)items.push({id:"__other",amountPaise:other,label:otherLabel});
    return <section className="cf-card space-y-4">
        <div><h3 className="font-bold">{title}</h3><p className="mt-1 text-xs" style={muted}>Gross classified expenses · {formatExactPaise(total)}</p></div>
        {!items.length?<p className="py-8 text-center text-sm" style={muted}>No classified expenses in this selection.</p>:<div className="space-y-4">{items.map((row,i)=>{
            const percent=percentOf(row.amountPaise,total);
            return <div key={row.id+":"+i}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs"><span className="min-w-0 break-all font-medium">{row.label||"General"}</span><span className="tabular-nums" style={muted}>{formatExactPaise(row.amountPaise)} · {percent}%</span></div>
                <div className="h-2 rounded-full overflow-hidden" style={{background:"var(--bg-subtle)"}}><div className="h-full rounded-full" style={{width:percent+"%",background:color}}/></div>
            </div>;
        })}</div>}
    </section>;
}
export default function AnalyticsChartsGrid({data,bounds,wallets}){
    const s=data.summary;
    const map=new Map(wallets.map(w=>[String(w._id),w.accName]));
    const kpis=[
        ["Income",s.incomePaise,"#16a34a"],
        ["Gross expenses",s.expensePaise,"var(--accent)"],
        ["Refunds",s.refundPaise,"#0284c7"],
        ["Classified net flow",s.classifiedNetPaise,BigInt(s.classifiedNetPaise)<0n?"#dc2626":"#16a34a"]
    ];
    return <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {kpis.map(([name,value,color])=><div className="cf-card min-w-0" key={name}><p className="text-xs font-medium" style={muted}>{name}</p><p className="mt-2 break-words text-lg font-bold tabular-nums sm:text-2xl" style={{color}}>{formatExactPaise(value)}</p></div>)}
        </div>
        <div className="cf-card flex flex-wrap items-center justify-between gap-2 text-xs" style={muted}>
            <span>Expenses after refunds: <strong style={{color:"var(--text-main)"}}>{formatExactPaise(s.netExpensePaise)}</strong></span>
            <span>Classified net flow = income − expenses + refunds. It is not your account balance.</span>
        </div>
        <TrendChart key={JSON.stringify(data.filters)} trend={data.trend} bounds={bounds} unit={data.filters.granularity}/>
        <div className="grid gap-4 xl:grid-cols-2">
            <Breakdown title="Spending by category" rows={data.categories} total={s.expensePaise} other={data.categoryOtherPaise} otherLabel="Other categories" label={id=>id} color="var(--accent)"/>
            <Breakdown title="Spending by account" rows={data.accounts} total={s.expensePaise} other={data.accountOtherPaise} otherLabel="Other accounts" label={id=>map.get(id)||"Account name unavailable"} color="#0284c7"/>
        </div>
        <section className="cf-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Ledger coverage</h3><Link to="/transactions" className="text-xs font-semibold" style={{color:"var(--accent)"}}>Open transaction ledger →</Link></div>
            <p className="text-xs" style={muted}>Only accepted, valid INR entries contribute to the activity charts. Unclassified movements, transfers and adjustments remain outside income and expenses.</p>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[
                ["Accepted ledger rows",s.acceptedCount],["Unclassified",s.unclassifiedCount],["Transfer legs",s.transferLegCount],["Adjustments",s.adjustmentCount],
                ["Awaiting review",s.pendingCount],["Marked duplicate",s.duplicateCount],["Invalid / legacy rows",s.invalidCount]
            ].map(([name,n])=><div key={name} className="rounded-lg p-3" style={{background:"var(--bg-subtle)"}}><p className="text-xs" style={muted}>{name}</p><p className="mt-1 text-lg font-bold tabular-nums">{n.toLocaleString("en-IN")}</p></div>)}</div>
            {s.unclassifiedCount>0&&<p className="text-xs" style={muted}>Unclassified debits: <strong>{formatExactPaise(s.unclassifiedDebitPaise)}</strong> · Unclassified credits: <strong>{formatExactPaise(s.unclassifiedCreditPaise)}</strong>. Classify these to improve the charts.</p>}
        </section>
    </div>;
}
