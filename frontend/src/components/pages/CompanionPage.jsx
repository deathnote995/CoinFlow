import {useCallback,useEffect,useRef,useState} from "react";
import AppSidebarShell from "../layout/AppSidebarShell.jsx";
import {listCompanion,createPairing,revokeDevice,resolveAccount} from "../../services/companionApi.js";
import {useDashboardStore} from "../../store/useDashboardStore.js";

const style={backgroundColor:"var(--bg-app)",borderColor:"var(--border-color)",color:"var(--text-main)"};
const muted={color:"var(--text-muted)"};
const localTime=date=>date?new Date(date).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}):"Not yet";
export default function CompanionPage(){
    const userId=useDashboardStore(s=>s.currentUser?.id);
    const [state,setState]=useState({devices:[],accounts:[]});
    const [label,setLabel]=useState("My Android phone");
    const [invitation,setInvitation]=useState(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");
    const [notice,setNotice]=useState("");
    const [choices,setChoices]=useState({});
    const [remaining,setRemaining]=useState(0);
    const lock=useRef(false);
    const refresh=useCallback(async signal=>{
        try{
            const result=await listCompanion(signal);
            if(!signal?.aborted&&useDashboardStore.getState().currentUser?.id===userId)setState(result.data);
        }catch(e){if(!signal?.aborted)setError(e.message);}
    },[userId]);
    useEffect(()=>{
        if(!userId)return;
        const controller=new AbortController();
        let inFlight=false;
        async function poll(){if(inFlight||document.visibilityState!=="visible")return;inFlight=true;try{await refresh(controller.signal);}finally{inFlight=false;}}
        void poll();const timer=setInterval(poll,8000);
        return ()=>{controller.abort();clearInterval(timer);};
    },[refresh,userId]);
    useEffect(()=>{
        if(!invitation)return;
        function tick(){const seconds=Math.max(0,Math.ceil((new Date(invitation.expiresAt)-Date.now())/1000));setRemaining(seconds);if(!seconds)setInvitation(null);}
        tick();const interval=setInterval(tick,1000);return ()=>clearInterval(interval);
    },[invitation]);
    const active=state.devices.filter(d=>d.status==="ACTIVE"&&new Date(d.tokenExpiresAt)>Date.now());
    const pending=state.accounts.filter(a=>a.status==="PENDING");
    async function action(fn,success){
        if(lock.current)return;
        lock.current=true;setBusy(true);setError("");setNotice("");
        try{
            const result=await fn();
            if(useDashboardStore.getState().currentUser?.id!==userId)return;
            success?.(result);
            await refresh();
        }catch(e){setError(e.message);}
        finally{lock.current=false;setBusy(false);}
    }
    async function pair(e){e.preventDefault();await action(()=>createPairing(label),r=>{setInvitation(r.data);setNotice("Pairing code created. Enter it in the companion app within five minutes.");});}
    async function copy(){try{await navigator.clipboard.writeText(invitation.code);setNotice("Pairing code copied.");}catch{setNotice("Select the code and copy it manually.");}}
    async function resolve(a,kind){
        if(kind==="CREATE"&&a.candidates.length&&!window.confirm("Possible matching accounts exist. Create a separate account only if this is genuinely a different bank account. Continue?"))return;
        const walletId=choices[a.id]||"";
        if(kind==="LINK"&&!walletId)return;
        await action(()=>resolveAccount(a.id,{action:kind,...(kind==="LINK"?{walletId}:{})}),()=>{
            setNotice("Account linked. Pending notifications will sync on the phone. Tap Sync now there if needed.");
            void useDashboardStore.getState().fetchDashboardData({force:true});
        });
    }
    return <AppSidebarShell pageTitle="Mobile companion" pageSubtitle="Connect your Android phone for automatic bank notification syncing">
        <div className="grid gap-4 lg:grid-cols-2">
            <section className="cf-card space-y-4">
                <div><h2 className="text-xl font-bold tracking-tight">Connect a phone</h2><p className="mt-1 text-sm" style={muted}>Pair once with a short-lived code. No CoinFlow password is stored on the phone.</p></div>
                <form onSubmit={pair} className="space-y-3">
                    <label className="block text-xs font-semibold">Device name<input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" style={style} required maxLength={60} value={label} onChange={e=>setLabel(e.target.value)}/></label>
                    <button type="submit" disabled={busy} className="cf-btn-primary text-sm disabled:opacity-50">Generate pairing code</button>
                </form>
                {invitation&&<div className="space-y-2 rounded-xl border p-3" style={style}>
                    <div className="flex flex-wrap justify-between gap-2 text-xs"><strong>One-time pairing code</strong><span>Expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,"0")}</span></div>
                    <code className="block break-all select-all text-sm">{invitation.code}</code>
                    <div className="flex gap-2"><button type="button" className="cf-btn-primary text-xs" onClick={copy}>Copy code</button><button className="rounded-lg border px-2 text-xs" type="button" style={style} onClick={()=>setInvitation(null)}>Hide</button></div>
                </div>}
                <ol className="list-decimal space-y-2 pl-4 text-xs" style={muted}>
                    <li>Install the CoinFlow Companion Android APK built from the project.</li>
                    <li>For local testing connect the phone by USB and run <code>adb reverse tcp:3000 tcp:3000</code>.</li>
                    <li>Enter the code in the phone app and enable automatic SMS syncing.</li>
                    <li>Confirm a detected bank account once, then future matching SMS entries sync automatically.</li>
                </ol>
            </section>
            <section className="cf-card space-y-4">
                <div><h2 className="text-xl font-bold tracking-tight">Paired devices</h2><p className="mt-1 text-xs" style={muted}>{active.length} active · Tokens expire after 90 days or on password reset.</p></div>
                {!state.devices.length?<p className="py-8 text-center text-sm" style={muted}>No devices connected yet.</p>:state.devices.map(d=><div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3" key={d.id} style={style}>
                    <div><p className="text-sm font-semibold">{d.label}</p><p className="text-xs" style={muted}>{d.status==="PENDING"?"Awaiting pairing":new Date(d.tokenExpiresAt)>Date.now()?"Connected":"Expired"} · Last synced: {localTime(d.lastSeenAt)}</p></div>
                    <button type="button" className="text-xs font-semibold text-red-500" disabled={busy} onClick={()=>{if(window.confirm("Revoke this device? Future sync requests will be rejected."))void action(()=>revokeDevice(d.id),()=>{if(invitation?.device.id===d.id)setInvitation(null);setNotice("Device revoked.");});}}>Revoke</button>
                </div>)}
                <div className="rounded-xl p-3 text-xs" style={{background:"var(--bg-subtle)",color:"var(--text-muted)"}}>Only supported financial SMS patterns are parsed on the phone. OTPs, personal conversations and raw SMS bodies are not uploaded. You can pause or disconnect from the phone at any time.</div>
            </section>
        </div>
        {error&&<p role="alert" className="cf-card text-sm text-red-500">{error}</p>}
        {notice&&<p role="status" className="text-sm font-semibold text-emerald-600">{notice}</p>}
        <section className="cf-card space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-lg font-bold">Detected accounts</h2><p className="text-xs mt-1" style={muted}>Confirm each bank and masked account once. Masked digits are not enough to silently merge accounts.</p></div><button type="button" onClick={()=>refresh()} className="rounded-lg border px-3 py-2 text-xs" style={style}>Refresh</button></div>
            {pending.length===0&&<p className="text-sm" style={muted}>No accounts awaiting confirmation.</p>}
            {state.accounts.map(a=><div key={a.id} className="rounded-lg border p-3 space-y-3" style={style}>
                <div className="flex items-center justify-between gap-2"><div><strong className="text-sm">{a.bankName} · •••• {a.last4}</strong><p className="text-xs" style={muted}>{state.devices.find(d=>d.id===a.deviceId)?.label||"Android phone"}</p></div><span className="cf-badge-accent">{a.status==="LINKED"?"Linked":"Confirmation needed"}</span></div>
                {a.status==="LINKED"?<p className="text-xs">Syncing to <b>{a.walletName}</b></p>:<>
                    {a.candidates.length>0&&<label className="block text-xs font-semibold">Match an existing account<select style={style} className="mt-1 block w-full rounded-lg border p-2 text-sm" value={choices[a.id]||""} onChange={e=>setChoices(s=>({...s,[a.id]:e.target.value}))}><option value="">Select account</option>{a.candidates.map(w=><option key={w.id} value={w.id}>{w.name}{w.last4?" •"+w.last4:" (mask unknown)"}</option>)}</select></label>}
                    <div className="flex flex-wrap gap-2">{a.candidates.length>0&&<button type="button" disabled={busy||!choices[a.id]} className="cf-btn-primary text-xs disabled:opacity-40" onClick={()=>resolve(a,"LINK")}>Link selected account</button>}<button type="button" disabled={busy} className={a.candidates.length?"rounded-lg border px-3 py-2 text-xs":"cf-btn-primary text-xs"} style={a.candidates.length?style:undefined} onClick={()=>resolve(a,"CREATE")}>Create detected account</button></div>
                </>}
            </div>)}
        </section>
        <section className="cf-card text-sm space-y-2"><h2 className="font-bold">Supported SMS templates</h2><p>SBI UPI debit with masked account/date/reference; PNB UPI debit or credit with transaction timestamp, reference and optional available balance.</p><p className="text-xs" style={muted}>A supported bank sender header and full recognized format are required. Unsupported, partial, OTP and failed-payment messages are ignored; new bank templates can be added as examples become available.</p></section>
    </AppSidebarShell>;
}
