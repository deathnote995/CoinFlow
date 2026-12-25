import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useThemeStore} from "../../store/useThemeStore.js";
import {useDashboardStore} from "../../store/useDashboardStore.js";
import {completeTrend,formatExactPaise,percentOf,periodLabel} from "../../utils/analytics.js";
import {formatMoney} from "../../utils/money.js";
import "./analytics-dashboard.css";

const COLORS=["#e98646","#18a999","#6378e9","#bb83d9","#e0b543","#4da8d9","#d46f8a","#8091a8","#7fba57","#c79b73","#9280db","#879baf","#a6acb7"];
const MOVEMENT=[{key:"movementCreditPaise",label:"Credits",color:"#14b8a6"},{key:"movementDebitPaise",label:"Debits",color:"#f18b4a"}];
const CONFIRMED=[{key:"incomePaise",label:"Income",color:"#14b8a6"},{key:"expensePaise",label:"Expenses",color:"#f18b4a"},{key:"refundPaise",label:"Refunds",color:"#818cf8"}];
const exact=formatExactPaise;
const value=(row,key)=>BigInt(row?.[key]??"0");
const sum=(rows,key)=>rows.reduce((n,row)=>n+value(row,key),0n);
const compact=(paise)=>{
    const rupees=Number(paise)/100;
    return new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",notation:"compact",maximumFractionDigits:1}).format(rupees);
};
const Dot=({color})=><span className="cf-a-dot" style={{background:color}}/>;
function Card({title,subtitle,action,children,className=""}){
    return <section className={"cf-a-card "+className}><header className="cf-a-card-head"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action}</header>{children}</section>;
}
function Metric({label,amount,tone,icon,detail}){
    return <div className="cf-a-metric"><div className="cf-a-metric-label"><span>{label}</span><span className={"cf-a-metric-icon "+tone} aria-hidden="true">{icon}</span></div><strong className={tone} title={exact(amount)}>{exact(amount)}</strong><p>{detail}</p></div>;
}
function Legend({series}){return <div className="cf-a-legend">{series.map(s=><span key={s.key}><Dot color={s.color}/>{s.label}</span>)}</div>;}
function TrendCanvas({rows,series,unit,kind}){
    const canvas=useRef(null);
    const theme=useThemeStore(s=>s.theme);
    const [index,setIndex]=useState(null);
    const selected=index===null?null:rows[index];
    useEffect(()=>{
        const el=canvas.current;
        if(!el)return;
        function draw(){
            const rect=el.getBoundingClientRect();
            if(!rect.width||!rect.height)return;
            const dpr=Math.min(window.devicePixelRatio||1,2);
            el.width=Math.round(rect.width*dpr);el.height=Math.round(rect.height*dpr);
            const ctx=el.getContext("2d");if(!ctx)return;
            ctx.scale(dpr,dpr);
            const w=rect.width,h=rect.height,style=getComputedStyle(el);
            const muted=style.getPropertyValue("--a-muted").trim()||"#64748b";
            const grid=style.getPropertyValue("--a-line").trim()||"#dce1e9";
            const max=rows.reduce((m,r)=>series.reduce((n,s)=>value(r,s.key)>n?value(r,s.key):n,m),0n);
            const left=64,right=12,top=14,bottom=32,plotW=Math.max(1,w-left-right),plotH=Math.max(1,h-top-bottom);
            const x=i=>left+(i+.5)*plotW/Math.max(1,rows.length);
            const y=n=>top+plotH*(1-(max?Number(n*10000n/max)/10000:0));
            ctx.font="10px system-ui";ctx.textBaseline="middle";
            for(let j=0;j<=4;j++){
                const py=top+j*plotH/4;
                ctx.strokeStyle=grid;ctx.lineWidth=1;ctx.setLineDash(j===4?[]:[3,4]);
                ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(w-right,py);ctx.stroke();ctx.setLineDash([]);
                ctx.fillStyle=muted;ctx.textAlign="right";ctx.fillText(compact(max*BigInt(4-j)/4n),left-8,py);
            }
            const every=Math.max(1,Math.ceil(rows.length/Math.max(2,Math.floor(plotW/58))));
            rows.forEach((r,i)=>{
                if(i%every===0||i===rows.length-1&&i%every>every/2){
                    ctx.fillStyle=muted;ctx.textAlign="center";ctx.fillText(periodLabel(r.period,unit),x(i),h-13);
                }
            });
            for(const [si,s] of series.entries()){
                ctx.fillStyle=s.color;ctx.strokeStyle=s.color;ctx.lineWidth=2.5;
                if(kind==="bar"){
                    const slot=plotW/Math.max(1,rows.length),bw=Math.min(22,slot/(series.length+1.5));
                    rows.forEach((r,i)=>{
                        const n=value(r,s.key);if(n===0n)return;
                        const px=x(i)+(si-(series.length-1)/2)*(bw+2)-bw/2;
                        const py=y(n),bh=Math.max(1,top+plotH-py);
                        ctx.beginPath();ctx.roundRect(px,py,bw,bh,[3,3,0,0]);ctx.fill();
                    });
                }else{
                    if(!rows.length)continue;
                    const colors=ctx.createLinearGradient(0,top,0,top+plotH);colors.addColorStop(0,s.color+"35");colors.addColorStop(1,s.color+"04");
                    ctx.beginPath();ctx.moveTo(x(0),top+plotH);rows.forEach((r,i)=>ctx.lineTo(x(i),y(value(r,s.key))));ctx.lineTo(x(rows.length-1),top+plotH);ctx.closePath();ctx.fillStyle=colors;ctx.fill();
                    ctx.beginPath();rows.forEach((r,i)=>i===0?ctx.moveTo(x(i),y(value(r,s.key))):ctx.lineTo(x(i),y(value(r,s.key))));ctx.stroke();
                    rows.forEach((r,i)=>{ctx.beginPath();ctx.fillStyle=s.color;ctx.arc(x(i),y(value(r,s.key)),i===index?4:2.5,0,Math.PI*2);ctx.fill();});
                }
            }
            if(index!==null&&rows[index]){
                ctx.strokeStyle=muted;ctx.setLineDash([4,3]);ctx.beginPath();ctx.moveTo(x(index),top);ctx.lineTo(x(index),top+plotH);ctx.stroke();
            }
        }
        draw();const obs=new ResizeObserver(draw);obs.observe(el);
        return ()=>obs.disconnect();
    },[rows,series,unit,kind,theme,index]);
    function point(event){
        const rect=event.currentTarget.getBoundingClientRect();
        const fraction=(event.clientX-rect.left-64)/Math.max(1,rect.width-76);
        setIndex(Math.max(0,Math.min(rows.length-1,Math.floor(fraction*rows.length))));
    }
    return <div className="cf-a-chart-wrap">
        <canvas ref={canvas} className="cf-a-canvas" aria-label="Recorded trend chart. Expand exact amounts for accessible values." role="img" onPointerMove={point} onPointerLeave={()=>setIndex(null)} onClick={point}/>
        {selected&&<div className="cf-a-tooltip"><strong>{periodLabel(selected.period,unit)}</strong>{series.map(s=><span key={s.key}><Dot color={s.color}/>{s.label}<b>{exact(String(value(selected,s.key)))}</b></span>)}</div>}
    </div>;
}
function Trend({data,bounds,mode}){
    const unit=data.filters.granularity;
    const {rows,sparse}=completeTrend(data.trend,bounds,unit);
    const series=mode==="movement"?MOVEMENT:CONFIRMED;
    const [kind,setKind]=useState("line");
    const [page,setPage]=useState(null);
    const size=12,pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(page??pages-1,pages-1);
    const visible=rows.slice(current*size,(current+1)*size);
    const any=rows.some(r=>series.some(s=>value(r,s.key)>0n));
    return <Card title={mode==="movement"?"Money movement":"Income & spending"} subtitle={({day:"Daily",week:"Weekly · Monday start",month:"Monthly",year:"Yearly"})[unit]+" · "+(mode==="movement"?"Recorded credits and debits":"Confirmed income, expenses and refunds")} className="cf-a-trend" action={<div className="cf-a-segment"><button aria-pressed={kind==="line"} onClick={()=>setKind("line")}>Line</button><button aria-pressed={kind==="bar"} onClick={()=>setKind("bar")}>Bars</button></div>}>
        <Legend series={series}/>
        {!any?<div className="cf-a-empty">No activity for this selection.</div>:<>
            <TrendCanvas key={current+":"+mode} rows={visible} series={series} unit={unit} kind={kind}/>
            <div className="cf-a-chart-foot"><span>{sparse?"Only periods with activity":"IST · "+(visible[0]?periodLabel(visible[0].period,unit)+" – "+periodLabel(visible.at(-1).period,unit):"")}</span>{pages>1&&<div className="cf-a-pages"><button aria-label="Earlier periods" disabled={!current} onClick={()=>setPage(current-1)}>‹</button><span>{current+1}/{pages}</span><button aria-label="Later periods" disabled={current===pages-1} onClick={()=>setPage(current+1)}>›</button></div>}</div>
            <details className="cf-a-details"><summary>Exact amounts</summary><div className="cf-a-table-wrap"><table><thead><tr><th>Period</th>{series.map(s=><th key={s.key}>{s.label}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.period}><th>{periodLabel(r.period,unit)}</th>{series.map(s=><td key={s.key}>{exact(String(value(r,s.key)))}</td>)}</tr>)}</tbody></table></div></details>
        </>}
    </Card>;
}
function breakdownItems(rows,other,total,label,max=6){
    const top=rows.slice(0,max).map(r=>({...r,label:label(r.id)}));
    const remainder=BigInt(other)+sum(rows.slice(max),"amountPaise");
    if(remainder>0n)top.push({id:"__other",label:"Other",amountPaise:String(remainder)});
    return top.map((r,i)=>({...r,color:COLORS[i%COLORS.length],pct:percentOf(r.amountPaise,total)}));
}
function Donut({rows,other,total,title,subtitle,label}){
    const items=breakdownItems(rows,other,total,label,5);
    let position=0;
    const stops=items.map((r,i)=>{const start=position;position+=Number(BigInt(r.amountPaise)*1000000n/(BigInt(total)||1n))/10000;return r.color+" "+start+"% "+(i===items.length-1?100:position)+"%";});
    return <Card title={title} subtitle={subtitle} className="cf-a-donut-card">
        {!items.length?<div className="cf-a-empty">No debits in this period.</div>:<>
            <div className="cf-a-ring" role="img" aria-label={title+": "+exact(total)} style={{background:"conic-gradient("+stops.join(",")+")"}}><div className="cf-a-ring-center"><span>Total</span><strong title={exact(total)}>{compact(total)}</strong></div></div>
            <div className="cf-a-ring-legend">{items.map(r=><div key={r.id}><span className="cf-a-ring-name"><Dot color={r.color}/><span title={r.label}>{r.label}</span></span><strong title={exact(r.amountPaise)}>{r.pct}%</strong></div>)}</div>
            <details className="cf-a-details"><summary>Category amounts</summary><div className="cf-a-table-wrap"><table><tbody>{rows.map(r=><tr key={r.id}><th>{label(r.id)}</th><td>{exact(r.amountPaise)}</td></tr>)}{BigInt(other)>0n&&<tr><th>Other categories</th><td>{exact(other)}</td></tr>}</tbody></table></div></details>
        </>}
    </Card>;
}
function AccountBreakdown({rows,other,total,wallets,mode}){
    const names=new Map(wallets.map(w=>[String(w._id),w.accName]));
    const items=breakdownItems(rows,other,total,id=>names.get(id)||"Account unavailable",5);
    return <Card title={mode==="movement"?"Debits by account":"Spending by account"} subtitle={"Total · "+exact(total)}>
        {!items.length?<div className="cf-a-empty">No outflow in this selection.</div>:<div className="cf-a-ranked">{items.map(r=><div key={r.id}><div><span title={r.label}>{r.label}</span><strong>{exact(r.amountPaise)}</strong></div><div className="cf-a-track"><span style={{width:r.pct+"%",background:r.color}}/></div></div>)}</div>}
    </Card>;
}
export function CurrentPosition(){
    const s=useDashboardStore(x=>x.financialSummary);
    const loading=useDashboardStore(x=>x.loading);
    const error=useDashboardStore(x=>x.error);
    const refresh=useDashboardStore(x=>x.fetchDashboardData);
    return <Card className="cf-a-position" title="Financial position" subtitle="Current balances · independent of date filters" action={<Link to="/wallets">Accounts ↗</Link>}>
        {!s?<div className="cf-a-empty">{loading?"Loading balances…":error||"Balances unavailable."}{!loading&&<button onClick={()=>refresh({force:true})}>Retry</button>}</div>:<>
          <div className="cf-a-position-total"><span>{s.isPartial?"Known net worth":"Net worth"}</span><strong>{formatMoney(s.totalNetWorthPaise)}</strong></div>
          <div className="cf-a-position-grid">{[["Liquid balance",s.liquidBalancePaise],["Deposits",s.depositBalancePaise],["Investments",s.investmentBalancePaise],["Assets",s.totalAssetsPaise],["Liabilities",s.totalLiabilitiesPaise]].map(([label,n])=><div key={label}><span>{label}</span><b>{formatMoney(n)}</b></div>)}<div><span>Accounts</span><b>{s.activeWalletsCount}</b></div></div>
          <p className="cf-a-position-info">{s.runningFDsCount} FD · {s.runningRDsCount} RD · {s.creditCardsCount} credit card{s.creditCardsCount===1?"":"s"}</p>
          {(s.isPartial||s.estimatedBalanceCount>0)&&<p className="cf-a-note">{s.isPartial?s.unknownBalanceCount+" unknown balance(s). ":""}{s.estimatedBalanceCount>0?s.estimatedBalanceCount+" estimated balance(s).":""}</p>}
          {error&&<p className="cf-a-note">Refresh failed. Showing previously loaded balances.</p>}
        </>}
    </Card>;
}
function NetBars({data,bounds,mode}){
    const {rows}=completeTrend(data.trend,bounds,data.filters.granularity);
    const last=rows.slice(-12).map(r=>({period:r.period,net:mode==="movement"?value(r,"movementCreditPaise")-value(r,"movementDebitPaise"):value(r,"incomePaise")-value(r,"expensePaise")+value(r,"refundPaise")}));
    const max=last.reduce((m,r)=>{const n=r.net<0n?-r.net:r.net;return n>m?n:m;},0n);
    return <Card title={mode==="movement"?"Net recorded movement":"Net confirmed flow"} subtitle="Latest 12 displayed periods · positive / negative">
       {!max?<div className="cf-a-empty">No net movement in these periods.</div>:<div className="cf-a-net-bars" role="img" aria-label="Positive and negative net flow. Individual values available in exact amounts.">{last.map(r=><div className="cf-a-net-column" key={r.period}><div title={periodLabel(r.period,data.filters.granularity)+": "+exact(String(r.net))} className="cf-a-net-slot"><span style={{height:(r.net<0n?0:Number(r.net*100n/max))+"%",background:"#14b8a6"}}/></div><div className="cf-a-net-slot negative"><span style={{height:(r.net>0n?0:Number(-r.net*100n/max))+"%",background:"#f18b4a"}}/></div><small>{periodLabel(r.period,data.filters.granularity)}</small></div>)}</div>}
       {max>0n&&<details className="cf-a-details"><summary>Exact net amounts</summary><div className="cf-a-table-wrap"><table><tbody>{last.map(r=><tr key={r.period}><th>{periodLabel(r.period,data.filters.granularity)}</th><td>{exact(String(r.net))}</td></tr>)}</tbody></table></div></details>}
    </Card>;
}
export default function AnalyticsChartsGrid({data,bounds,wallets}){
    const [mode,setMode]=useState("movement");
    const s=data.summary, isMovement=mode==="movement";
    const total=isMovement?s.movementDebitPaise:s.expensePaise;
    const eligible=Math.max(0,s.acceptedCount-s.transferLegCount-s.adjustmentCount);
    const classified=Math.max(0,eligible-s.unclassifiedCount);
    const coverage=eligible?Math.round(classified/eligible*100):0;
    return <>
        <div className="cf-a-mode"><div><h2>Activity overview</h2><p>{isMovement?"Credits and debits, excluding recorded transfer legs and adjustments. Not all debits are expenses.":"Confirmed classifications only. Unknown movements remain separate."}</p></div><div className="cf-a-segment"><button aria-pressed={isMovement} onClick={()=>setMode("movement")}>All movements</button><button aria-pressed={!isMovement} onClick={()=>setMode("confirmed")}>Income & expenses</button></div></div>
        <div className="cf-a-metrics">
            <Metric label={isMovement?"Recorded credits":"Income"} amount={isMovement?s.movementCreditPaise:s.incomePaise} tone="positive" icon="↙" detail={isMovement?"Accepted credits":"Confirmed earnings"}/>
            <Metric label={isMovement?"Recorded debits":"Gross expenses"} amount={total} tone="outflow" icon="↗" detail={isMovement?"Accepted debits":"Confirmed spending"}/>
            <Metric label="Refunds" amount={s.refundPaise} tone="refund" icon="↩" detail="Recognized reversals"/>
            <Metric label={isMovement?"Net movement":"Net confirmed flow"} amount={isMovement?s.movementNetPaise:s.classifiedNetPaise} tone={BigInt(isMovement?s.movementNetPaise:s.classifiedNetPaise)<0n?"negative":"positive"} icon="⇄" detail="Not your account balance"/>
        </div>
        <div className="cf-a-grid-main">
            <Trend key={JSON.stringify(data.filters)} data={data} bounds={bounds} mode={mode}/>
            <Donut rows={isMovement?data.debitCategories:data.categories} other={isMovement?data.debitCategoryOtherPaise:data.categoryOtherPaise} total={total} title={isMovement?"Debit breakdown":"Spending mix"} subtitle={isMovement?"Debits by category or payment channel":"Confirmed expenses by category"} label={id=>id==="General"&&isMovement?"Unspecified / general":id}/>
        </div>
        <div className="cf-a-grid-secondary">
            <NetBars data={data} bounds={bounds} mode={mode}/>
            <AccountBreakdown rows={isMovement?data.debitAccounts:data.accounts} other={isMovement?data.debitAccountOtherPaise:data.accountOtherPaise} total={total} wallets={wallets} mode={mode}/>
            <CurrentPosition/>
        </div>
        <Card title="Data quality" subtitle={eligible?classified+" of "+eligible+" eligible movements have confirmed income / expense / refund types":"No eligible movement in this selection"} action={<Link to="/transactions">Open ledger ↗</Link>}>
            <div className="cf-a-quality"><div className="cf-a-quality-meter"><div className="cf-a-track"><span style={{background:"#14b8a6",width:coverage+"%"}}/></div><span>{coverage}% confirmed types</span></div><div><strong>{s.unresolvedCount}</strong><span>Unspecified purpose</span></div><div><strong>{s.unclassifiedCount}</strong><span>Other / unconfirmed movements</span></div><div><strong>{s.pendingCount}</strong><span>Duplicate review</span></div></div>
            <details className="cf-a-details"><summary>Coverage details</summary><p>{s.acceptedCount} accepted · {s.transferLegCount} transfer legs · {s.adjustmentCount} adjustments · {s.duplicateCount} marked duplicate · {s.invalidCount} invalid / legacy. AI categories, if enabled, are inferred. Unclassified credits {exact(s.unclassifiedCreditPaise)} and debits {exact(s.unclassifiedDebitPaise)}. Transfers, cash movements and investments are not treated as income or expenses automatically.</p></details>
        </Card>
    </>;
}
