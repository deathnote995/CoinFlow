import { useDashboardStore } from "../../store/useDashboardStore.js";
import { formatMoney } from "../../utils/money.js";


const FinancialSummary = () => {

    const summary = useDashboardStore(
        (s) => s.financialSummary
    );

    const loading = useDashboardStore(
        (s) => s.loading
    );

    const error = useDashboardStore(
        (s) => s.error
    );

    const refresh = useDashboardStore(
        (s) => s.fetchDashboardData
    );


    if (!summary) {

        return (
            <div className="cf-card space-y-3">

                <p className="text-sm">
                    {loading
                        ? "Loading financial summary..."
                        : error || "Financial summary unavailable."}
                </p>

                {!loading && (
                    <button
                        className="cf-btn-primary text-xs"
                        onClick={refresh}
                    >
                        Retry
                    </button>
                )}

            </div>
        );
    }


    const cards = [

        {
            label: summary.isPartial
                ? "Known Net Worth"
                : "Net Worth",

            amount: summary.totalNetWorthPaise
        },

        {
            label: "Liquid Balance",
            amount: summary.liquidBalancePaise
        },

        {
            label: "Fixed & Recurring Deposits",
            amount: summary.depositBalancePaise
        },

        {
            label: "Investments",
            amount: summary.investmentBalancePaise
        },

        {
            label: "Total Known Assets",
            amount: summary.totalAssetsPaise
        },

        {
            label: "Total Known Liabilities",
            amount: summary.totalLiabilitiesPaise,
            liability: true
        }

    ];


    return (

        <section className="space-y-4">

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">

                {cards.map((card) => (

                    <div
                        key={card.label}
                        className="cf-card"
                    >

                        <p
                            className="text-xs font-medium"
                            style={{
                                color: "var(--text-muted)"
                            }}
                        >
                            {card.label}
                        </p>

                        <p
                            className="mt-2 break-words text-2xl font-bold"
                            style={{
                                color: card.liability
                                    ? "#ef4444"
                                    : "var(--text-main)"
                            }}
                        >
                            {formatMoney(card.amount)}
                        </p>

                    </div>

                ))}

            </div>


            <div className="cf-card flex flex-wrap gap-6 text-sm">

                <span>
                    Accounts: <b>{summary.activeWalletsCount}</b>
                </span>

                <span>
                    FDs: <b>{summary.runningFDsCount}</b>
                </span>

                <span>
                    RDs: <b>{summary.runningRDsCount}</b>
                </span>

                <span>
                    Credit cards: <b>{summary.creditCardsCount}</b>
                </span>

            </div>


            {summary.isPartial && (

                <div className="cf-card text-sm text-amber-600 dark:text-amber-400">

                    Financial summary is incomplete because
                    {" "}{summary.unknownBalanceCount} account(s)
                    have unknown balances.

                    Displayed totals include known balances only.

                </div>

            )}


            {summary.estimatedBalanceCount > 0 && (

                <p className="text-xs text-amber-600">

                    Includes {summary.estimatedBalanceCount}
                    {" "}estimated account balance(s).

                </p>

            )}


            {loading && (
                <p className="text-xs">
                    Refreshing financial data...
                </p>
            )}


            {error && (
                <p role="alert" className="text-xs text-red-500">
                    Refresh failed. Displaying last loaded data: {error}
                </p>
            )}

        </section>

    );
};

export default FinancialSummary;