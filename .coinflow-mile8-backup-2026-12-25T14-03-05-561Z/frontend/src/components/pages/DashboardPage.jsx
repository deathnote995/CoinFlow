import { Link } from "react-router-dom";
import AppSidebarShell from "../layout/AppSidebarShell";
import FinancialSummary from "../dashboard/FinancialSummary";
import LedgerEntries from "../dashboard/LedgerEntries.jsx";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { useFinancialRefresh } from "../../hooks/useFinancialRefresh.js";
import { useLedgerHistory } from "../../hooks/useLedgerHistory.js";

export default function DashboardPage() {
  useFinancialRefresh();
  const wallets = useDashboardStore(s => s.wallets);
  const refreshSummary = useDashboardStore(s => s.fetchDashboardData);
  const history = useLedgerHistory({ page: 1, limit: 8 });
  return (
    <AppSidebarShell pageTitle="Analytics Dashboard" pageSubtitle="Your personal financial overview">
      <FinancialSummary />
      <section className="cf-card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Financial Accounts</h2>
          <Link to="/wallets" style={{ color: "var(--accent)" }} className="text-xs font-semibold">View all accounts →</Link>
        </div>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>View your bank accounts, credit cards, deposits and investments in one place.</p>
      </section>
      <section className="cf-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Recent activity</h2>
          <div className="flex flex-wrap gap-3 items-center">
            <button type="button" onClick={() => { history.refresh(); void refreshSummary({ force: true }); }} className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: "var(--border-color)" }}>Refresh</button>
            <Link to="/transactions" style={{ color: "var(--accent)" }} className="text-xs font-semibold">View all transactions →</Link>
          </div>
        </div>
        {history.loading && <p role="status" className="text-xs" style={{ color: "var(--text-muted)" }}>Updating…</p>}
        {history.error && <p role="alert" className="text-sm text-red-500">{history.error}{history.data ? " Showing previously loaded data." : ""}</p>}
        {history.data && <LedgerEntries entries={history.data.data} wallets={wallets} />}
      </section>
    </AppSidebarShell>
  );
}
