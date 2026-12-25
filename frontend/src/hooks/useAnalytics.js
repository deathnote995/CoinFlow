import {useEffect,useState} from "react";
import {fetchAnalytics} from "../services/analyticsApi.js";
import {useDashboardStore} from "../store/useDashboardStore.js";

export function useAnalytics(filters){
    const userId=useDashboardStore(s=>s.currentUser?.id);
    const revision=useDashboardStore(s=>s.ledgerRevision);
    const key=JSON.stringify(filters);
    const [state,setState]=useState({key:null,userId:null,data:null,loading:true,error:""});
    const [reload,setReload]=useState(0);
    useEffect(()=>{
        if(!userId)return;
        let active=true,running=false,controller;
        async function refresh(){
            if(running||document.visibilityState==="hidden")return;
            running=true;controller=new AbortController();
            setState(prev=>({key,userId,data:prev.key===key&&prev.userId===userId?prev.data:null,loading:true,error:""}));
            try{
                const data=await fetchAnalytics(JSON.parse(key),controller.signal);
                if(active)setState({key,userId,data,loading:false,error:""});
            }catch(err){
                if(active)setState(prev=>({...prev,loading:false,error:err.message||"Unable to load analytics."}));
            }finally{running=false;}
        }
        void refresh();
        const timer=setInterval(refresh,30000);
        window.addEventListener("focus",refresh);
        document.addEventListener("visibilitychange",refresh);
        return ()=>{
            active=false;controller?.abort();clearInterval(timer);
            window.removeEventListener("focus",refresh);
            document.removeEventListener("visibilitychange",refresh);
        };
    },[key,userId,revision,reload]);
    const current=state.key===key&&state.userId===userId;
    return {data:current?state.data:null,error:current?state.error:"",loading:!current||state.loading,refresh:()=>setReload(n=>n+1)};
}
