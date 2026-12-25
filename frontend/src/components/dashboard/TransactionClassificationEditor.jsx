import {useRef,useState} from "react";
import {updateClassification} from "../../services/transactionApi.js";
import {useDashboardStore} from "../../store/useDashboardStore.js";

const categories=["General","Food","Groceries","Transport","Shopping","Utilities","Entertainment","Healthcare","Education","Insurance","Bank charges","Cash withdrawal","Salary","Investment","Investment income","Refund","Rent","Housing","Travel","Personal care","Fitness","Taxes","Other purchases","Cash deposit","Loan payment","Credit card payment","Wallet top-up","Pension","Other"];
const style={backgroundColor:"var(--bg-app)",borderColor:"var(--border-color)",color:"var(--text-main)"};
export default function TransactionClassificationEditor({tx,onClose}){
    const [type,setType]=useState(tx.type);
    const [category,setCategory]=useState(tx.category||"General");
    const [remember,setRemember]=useState(false);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");
    const lock=useRef(false);
    const userId=useDashboardStore(s=>s.currentUser?.id);
    const types=tx.direction==="DEBIT"?["unclassified","expense"]:["unclassified","income","refund"];
    async function save(e){
        e.preventDefault();
        if(lock.current)return;
        lock.current=true;setBusy(true);setError("");
        try{
            await updateClassification(tx._id,{type,category,remember});
            const store=useDashboardStore.getState();
            if(store.currentUser?.id===userId){
                useDashboardStore.setState(s=>({ledgerRevision:s.ledgerRevision+1}));
                onClose();
            }
        }catch(err){setError(err.message||"Unable to save classification.");}
        finally{lock.current=false;setBusy(false);}
    }
    return <form className="w-full space-y-2 rounded-lg border p-3 text-xs" style={style} onSubmit={save}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1"><span>Transaction type</span><select className="block w-full rounded border p-2" style={style} value={type} onChange={e=>setType(e.target.value)} disabled={busy}>{types.map(v=><option key={v}>{v}</option>)}</select></label>
            <label className="space-y-1"><span>Category</span><input required list={"categories-"+tx._id} value={category} onChange={e=>setCategory(e.target.value)} maxLength={100} disabled={busy} className="block w-full rounded border p-2" style={style}/><datalist id={"categories-"+tx._id}>{categories.map(v=><option key={v} value={v}/>)}</datalist></label>
        </div>
        {tx.merchant&&<label className="flex items-center gap-2"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} disabled={busy}/>Remember this classification for {tx.merchant} ({tx.direction.toLowerCase()}) in future statements</label>}
        <p style={{color:"var(--text-muted)"}}>Changes classification only; the transaction amount and account balance remain unchanged.</p>
        {error&&<p role="alert" className="text-red-500">{error}</p>}
        <div className="flex gap-2"><button type="submit" className="cf-btn-primary text-xs" disabled={busy}>{busy?"Saving…":"Save"}</button><button type="button" className="rounded border px-3" style={style} disabled={busy} onClick={onClose}>Cancel</button></div>
    </form>;
}
