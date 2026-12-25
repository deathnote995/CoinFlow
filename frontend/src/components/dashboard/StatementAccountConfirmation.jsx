import {useState} from "react";
const border={borderColor:"var(--border-color)"};
const muted={color:"var(--text-muted)"};
export default function StatementAccountConfirmation({discovery,onConfirm,onReset,confirmedSelection,disabled=false}) {
    const candidates=discovery.candidates??[];
    const canCreate=discovery.canCreate===true;
    const [mode,setMode]=useState(candidates.length?"LINK":canCreate?"CREATE":"");
    const [walletId,setWalletId]=useState(discovery.recommendedWalletId??"");
    const [acknowledged,setAcknowledged]=useState(false);
    const reset=()=>{setAcknowledged(false);onReset?.();};
    const selected=candidates.find(w=>w.walletId===walletId&&w.isActive);
    const proposal=discovery.proposedWallet;
    return <fieldset disabled={disabled} className="space-y-3 rounded-xl border p-4 disabled:opacity-70" style={border}>
        <legend className="px-1 text-sm font-bold">Confirm financial account</legend>
        <p className="text-sm">{discovery.institutionName||"Bank not identified"}{discovery.accountLast4?" · •••• "+discovery.accountLast4:""}</p>
        {discovery.archivedCandidates?.length>0&&<p className="text-xs text-amber-600">A matching archived account exists. It cannot receive imports. Restore it first if it is the correct account.</p>}
        {candidates.length>0&&<label className="flex items-center gap-2 text-sm"><input type="radio" name="statementDestination" checked={mode==="LINK"} onChange={()=>{setMode("LINK");reset();}}/> Use existing account</label>}
        {mode==="LINK"&&<div className="space-y-2">{candidates.map(w=><label key={w.walletId} className="flex items-center gap-2 rounded-lg border p-3 text-sm" style={border}>
            <input type="radio" name="statementWallet" checked={walletId===w.walletId} onChange={()=>{setWalletId(w.walletId);reset();}}/>
            <span>{w.accName} <span className="text-xs" style={muted}>{w.accountLast4?"•••• "+w.accountLast4:""}</span></span>
        </label>)}</div>}
        {canCreate&&<label className="flex items-center gap-2 text-sm"><input type="radio" name="statementDestination" checked={mode==="CREATE"} onChange={()=>{setMode("CREATE");reset();}}/> Create {proposal?.accName||"a discovered bank account"}</label>}
        {mode==="CREATE"&&<p className="text-xs" style={muted}>The account will be created together with the transactions. You can rename it afterward.</p>}
        {(canCreate||candidates.length>0)?<>
            <label className="flex items-start gap-2 text-xs"><input className="mt-0.5" type="checkbox" checked={acknowledged} onChange={e=>{setAcknowledged(e.target.checked);onReset?.();}}/> I confirm that this statement belongs to the selected account.</label>
            <button type="button" disabled={!acknowledged||Boolean(confirmedSelection)||(mode==="LINK"&&!selected)||!mode}
                onClick={()=>onConfirm(mode==="CREATE"?{action:"CREATE",accName:proposal?.accName}:{action:"LINK",walletId,accName:selected.accName})}
                className="cf-btn-primary text-xs disabled:opacity-50">{confirmedSelection?"Account confirmed":"Confirm account"}</button>
        </>:<p className="text-xs text-amber-600">No eligible account. Create or restore a bank account in Wallets, then preview again.</p>}
    </fieldset>;
}
