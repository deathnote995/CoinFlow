import { Link } from "react-router-dom";
import AppSidebarShell from "../layout/AppSidebarShell";

const FamilyMembersPage = () => (
  <AppSidebarShell pageTitle="Family Plan" pageSubtitle="Household financial tracking is planned for a later release">
    <section className="cf-card max-w-2xl space-y-5">
      <div>
        <h2 className="text-xl font-bold">Family sharing is not available yet</h2>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          Your individual account remains active. CoinFlow does not currently invite other users,
          link their accounts, or share their financial data.
        </p>
      </div>
      <div className="space-y-3 border-t pt-4" style={{ borderColor: "var(--border-color)" }}>
        <h3 className="font-semibold">Planned family features</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm" style={{ color: "var(--text-muted)" }}>
          <li>Invite up to four additional household members with their own verified accounts.</li>
          <li>Each member chooses which accounts or transactions to share.</li>
          <li>Separate personal and combined household dashboards.</li>
          <li>Owner and member roles, consent, and revocable access.</li>
        </ul>
      </div>
      <Link to="/settings" className="cf-btn-primary inline-block text-xs">Return to profile</Link>
    </section>
  </AppSidebarShell>
);

export default FamilyMembersPage;
