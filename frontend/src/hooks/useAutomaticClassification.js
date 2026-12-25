import {useEffect,useState} from "react";
import {reclassifyLegacy} from "../services/transactionApi.js";
import {useDashboardStore} from "../store/useDashboardStore.js";

// Share one job between dashboard and ledger, including React StrictMode.
// Each write is idempotent on the backend; no personal data is cached here.
const running=new Map();
function run(userId){
    if(running.has(userId))return running.get(userId);
    const job=(async()=>{
        let total=0,more=false,aiAvailable=false;
        do{
            if(useDashboardStore.getState().currentUser?.id!==userId)return {total,more:false,aiAvailable:false};
            const result=await reclassifyLegacy();
            if(useDashboardStore.getState().currentUser?.id!==userId)return {total,more:false,aiAvailable:false};
            total+=result.processed;
            more=result.more;
            aiAvailable=result.aiAvailable===true;
            if(result.processed)useDashboardStore.setState(s=>({ledgerRevision:s.ledgerRevision+1}));
            // Yield between batches to avoid hammering a shared/free database.
            if(more&&total<5000)await new Promise(resolve=>setTimeout(resolve,250));
        }while(more&&total<5000);
        return {total,more,aiAvailable};
    })();
    running.set(userId,job);
    job.then(()=>running.delete(userId),()=>running.delete(userId));
    return job;
}
export function useAutomaticClassification(){
    const userId=useDashboardStore(s=>s.currentUser?.id);
    const [retry,setRetry]=useState(0);
    const [state,setState]=useState({userId:null,busy:false,error:"",total:0,more:false,aiAvailable:false});
    useEffect(()=>{
        if(!userId)return;
        let active=true;
        setState({userId,busy:true,error:"",total:0,more:false,aiAvailable:false});
        run(userId).then(result=>{if(active)setState({userId,busy:false,error:"",...result});})
            .catch(err=>{if(active)setState({userId,busy:false,error:err.message||"Automatic classification paused.",total:0,more:false,aiAvailable:false});});
        return ()=>{active=false;};
    },[userId,retry]);
    return {...(state.userId===userId?state:{busy:!!userId,error:"",total:0,more:false,aiAvailable:false}),retry:()=>setRetry(n=>n+1)};
}
