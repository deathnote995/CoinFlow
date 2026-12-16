// import { useEffect } from "react";
// import AppSidebarShell from "../layout/AppSidebarShell";
// import GlobalDateBar from "../dashboard/GlobalDateBar";
// import AnalyticsChartsGrid from "../dashboard/AnalyticsChartsGrid";
// import TransactionHistoryTable from "../dashboard/TransactionHistoryTable";
// import { useDashboardStore } from "../../store/useDashboardStore.js";

// const DashboardPage = () => {
//   const fetchDashboardData = useDashboardStore((s) => s.fetchDashboardData);
//   const planType = useDashboardStore((s) => s.accountPlan);
//   const dashboardView=useDashboardStore((s)=>s.dashboardView)

//   useEffect(() => {
//     fetchDashboardData();
//   }, [fetchDashboardData]);

//   return (
//     <AppSidebarShell
//       pageTitle="Analytics Dashboard"
//       pageSubtitle={
//         planType === "family" && dashboardView === "family"
//           ? "Family account view — cumulative household spend, member bifurcation & latest activity"
//           : planType === "family"
//           ?"Personal view inside Family account — tracking your own transactions"
//           :"Individual account view — personal wallets, spending trends & latest activity"
//       }
//     >
//       <GlobalDateBar />
//       <AnalyticsChartsGrid />
//       <TransactionHistoryTable />
//     </AppSidebarShell>
//   );
// };

// export default DashboardPage;

import { useEffect } from "react";
import { Link } from "react-router-dom";

import AppSidebarShell from "../layout/AppSidebarShell";
import FinancialSummary from "../dashboard/FinancialSummary";

import { useDashboardStore } from "../../store/useDashboardStore.js";


const DashboardPage = () => {

    const fetchDashboardData = useDashboardStore(
        (s) => s.fetchDashboardData
    );


    useEffect(() => {

        fetchDashboardData();

    }, [fetchDashboardData]);


    return (

        <AppSidebarShell
            pageTitle="Analytics Dashboard"
            pageSubtitle="Your personal financial overview"
        >

            <FinancialSummary />


            <section className="cf-card space-y-3">

                <div className="flex flex-wrap items-center justify-between gap-3">

                    <h2 className="text-lg font-semibold">
                        Financial Accounts
                    </h2>

                    <Link
                        to="/wallets"
                        style={{
                            color: "var(--accent)"
                        }}
                        className="text-xs font-semibold"
                    >
                        View all accounts &rarr;
                    </Link>

                </div>

                <p
                    className="text-sm"
                    style={{
                        color: "var(--text-muted)"
                    }}
                >
                    View your bank accounts, credit cards,
                    deposits and investments in one place.
                </p>

            </section>


            <section className="cf-card space-y-3">

                <h2 className="text-lg font-semibold">
                    Spending Analytics
                </h2>

                <p
                    className="text-sm"
                    style={{
                        color: "var(--text-muted)"
                    }}
                >
                    Transaction history, income and expense
                    analytics will become available after
                    transaction ingestion is integrated.
                </p>

            </section>

        </AppSidebarShell>

    );
};

export default DashboardPage;