import {useEffect,useState} from "react";
import { Link } from "react-router-dom";
import AppSidebarShell from "../layout/AppSidebarShell";
import {CurrentPosition} from "../dashboard/AnalyticsChartsGrid.jsx";
import {useAutomaticClassification} from "../../hooks/useAutomaticClassification.js";
import LedgerEntries from "../dashboard/LedgerEntries.jsx";
import GlobalDateBar from "../dashboard/GlobalDateBar.jsx";
import AnalyticsChartsGrid from "../dashboard/AnalyticsChartsGrid.jsx";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { useFinancialRefresh } from "../../hooks/useFinancialRefresh.js";
import { useLedgerHistory } from "../../hooks/useLedgerHistory.js";
import {useAnalytics} from "../../hooks/useAnalytics.js";
import {analyticsBounds,analyticsFilters} from "../../utils/analytics.js";
import {fetchWallets} from "../../services/walletApi.js";

export default function DashboardPage() {
  useFinancialRefresh();
  const classification=useAutomaticClassification();
  const wallets = useDashboardStore(s => s.wallets);
  const userId=useDashboardStore(s=>s.currentUser?.id);
  const revision=useDashboardStore(s=>s.ledgerRevision);
  const refreshSummary = useDashboardStore(s => s.fetchDashboardData);
  const range=useDashboardStore(s=>s.dateRange);
  const [walletId,setWalletId]=useState("");
  const [granularity,setGranularity]=useState("auto");
  const [archiveData,setArchiveData]=useState({userId:null,wallets:[]});
  const [accountError,setAccountError]=useState("");
  useEffect(()=>{
    if(!userId)return;
    let active=true;
    fetchWallets(true).then(result=>{
      if(!result?.success||!Array.isArray(result.data))throw new Error("Invalid account list.");
      if(active){setArchiveData({userId,wallets:result.data});setAccountError("");}
    }).catch(()=>{if(active)setAccountError("Some archived account names may be unavailable.");});
    return ()=>{active=false;};
  },[userId,revision]);
  const accounts=[...new Map([...(archiveData.userId===userId?archiveData.wallets:[]),...wallets].map(w=>[String(w._id),w])).values()];
  const bounds=analyticsBounds(range);
  const filters=analyticsFilters(range,walletId,granularity);
  const {granularity:unit,...ledgerFilters}=filters;
  const analytics=useAnalytics(filters);
  const history=useLedgerHistory({...ledgerFilters,page:1,limit:8});
  const refresh=()=>{analytics.refresh();history.refresh();void refreshSummary({force:true});};
  return (
    <AppSidebarShell pageTitle="Overview" pageSubtitle="Your personal financial analytics" analyticsMode>
      <div className="cf-analytics">
      <GlobalDateBar wallets={accounts} walletId={walletId} onWalletChange={setWalletId} granularity={granularity} onGranularityChange={setGranularity} onRefresh={refresh} loading={analytics.loading}/>
      {classification.busy&&<p role="status" className="cf-a-alert">Updating automatic transaction categories…</p>}
      {(classification.error||classification.more)&&<div className="cf-a-alert" role="status">{classification.error||"More entries can be classified."}<button onClick={classification.retry}>Retry automatic classification</button></div>}
      {accountError&&<p className="text-xs text-amber-600">{accountError}</p>}
      {analytics.loading&&<p role="status" className="text-xs" style={{color:"var(--text-muted)"}}>Loading {unit} activity…</p>}
      {analytics.error&&<div role="alert" className="cf-card space-y-2 text-sm text-red-500"><p>{analytics.error}{analytics.data?" Showing last loaded results for this selection.":""}</p><button type="button" className="cf-btn-primary text-xs" onClick={analytics.refresh}>Retry analytics</button></div>}
      {analytics.data?<AnalyticsChartsGrid data={analytics.data} bounds={bounds} wallets={accounts}/>:<CurrentPosition/>}
      <section className="cf-a-recent">
        <div className="cf-a-card-head">
          <div><h2 className="font-semibold">Recent activity</h2><p className="text-xs" style={{color:"var(--text-muted)"}}>Latest ledger rows in the selected date range and account.</p></div>
          <Link to="/transactions" style={{ color: "var(--accent)" }} className="text-xs font-semibold">View all transactions →</Link>
        </div>
        {history.loading && <p role="status" className="text-xs" style={{ color: "var(--text-muted)" }}>Updating…</p>}
        {history.error && <p role="alert" className="text-sm text-red-500">{history.error}{history.data ? " Showing previously loaded data." : ""}</p>}
        <details><summary>Show recent transactions</summary>{history.data && <LedgerEntries entries={history.data.data} wallets={accounts} editable={false} />}</details>
      </section>
      </div>
    </AppSidebarShell>
  );
}
