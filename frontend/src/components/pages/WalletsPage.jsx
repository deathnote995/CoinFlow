// import { useEffect, useState } from "react";
// import AppSidebarShell from "../layout/AppSidebarShell";
// import { useDashboardStore } from "../../store/useDashboardStore.js";

// const WalletsPage = () => {
//   const wallets = useDashboardStore((s) => s.wallets);
//   const fetchDashboardData = useDashboardStore((s) => s.fetchDashboardData);
//   const addWallet = useDashboardStore((s) => s.addWallet);

//   const [name, setName] = useState("");
//   const [type, setType] = useState("Bank");
//   const [balance, setBalance] = useState("");
//   const [lowThreshold, setLowThreshold] = useState("2000");

//   useEffect(() => {
//     if (!wallets.length) fetchDashboardData();
//   }, [wallets.length, fetchDashboardData]);

//   const handleCreate = async (e) => {
//     e.preventDefault();
//     if (!name.trim()) return;
//     await addWallet({ name, type, balance, lowThreshold });
//     setName("");
//     setBalance("");
//   };

//   return (
//     <AppSidebarShell
//       pageTitle="Manage Wallets"
//       pageSubtitle="Add wallets, track balances, and monitor low-balance thresholds"
//     >
//       <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
//         <form onSubmit={handleCreate} className="cf-card space-y-4 lg:col-span-4">
//           <h2 className="text-lg font-bold">Add New Wallet</h2>
//           <input
//             type="text"
//             required
//             placeholder="Wallet name (e.g. SBI Savings)"
//             value={name}
//             onChange={(e) => setName(e.target.value)}
//             style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" }}
//             className="w-full rounded-lg border px-3.5 py-2 text-sm"
//           />
//           <select
//             value={type}
//             onChange={(e) => setType(e.target.value)}
//             style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" }}
//             className="w-full rounded-lg border px-3.5 py-2 text-sm"
//           >
//             <option value="Bank">Bank Account</option>
//             <option value="UPI">UPI Wallet</option>
//             <option value="Card">Credit Card</option>
//             <option value="Cash">Cash</option>
//           </select>
//           <input
//             type="number"
//             min="0"
//             required
//             placeholder="Opening balance (₹)"
//             value={balance}
//             onChange={(e) => setBalance(e.target.value)}
//             style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" }}
//             className="w-full rounded-lg border px-3.5 py-2 text-sm"
//           />
//           <input
//             type="number"
//             min="0"
//             placeholder="Low balance alert threshold (₹)"
//             value={lowThreshold}
//             onChange={(e) => setLowThreshold(e.target.value)}
//             style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-color)", color: "var(--text-main)" }}
//             className="w-full rounded-lg border px-3.5 py-2 text-sm"
//           />
//           <button type="submit" className="cf-btn-primary w-full text-sm">
//             + Create Wallet
//           </button>
//         </form>

//         <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
//           {wallets.map((w) => {
//             const isLow = Number(w.balance) <= Number(w.lowThreshold || 0);
//             return (
//               <div key={w.id} className="cf-card flex flex-col justify-between space-y-3">
//                 <div className="flex items-start justify-between">
//                   <div>
//                     <span className="cf-badge-accent">{w.type}</span>
//                     <h3 className="mt-2 text-base font-bold">{w.name}</h3>
//                   </div>
//                   {isLow && (
//                     <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-500">
//                       Low Balance
//                     </span>
//                   )}
//                 </div>
//                 <div>
//                   <p className="text-2xl font-bold">₹{Number(w.balance).toLocaleString("en-IN")}</p>
//                   <p style={{ color: "var(--text-muted)" }} className="text-xs">
//                     Alert below ₹{Number(w.lowThreshold || 0).toLocaleString("en-IN")}
//                   </p>
//                 </div>
//               </div>
//             );
//           })}
//         </div>
//       </div>
//     </AppSidebarShell>
//   );
// };

// export default WalletsPage;

import { useEffect, useState } from "react";
import AppSidebarShell from "../layout/AppSidebarShell";
import FinancialSummary from "../dashboard/FinancialSummary";
import { useDashboardStore } from "../../store/useDashboardStore.js";
import { formatMoney } from "../../utils/money.js";

const ACCOUNT_TYPES = [
    ["BankAccount", "Bank Account"],
    ["Savings", "Savings Account"],
    ["Current", "Current Account"],
    ["Salary", "Salary Account"],
    ["Cash", "Cash"],
    ["Wallet", "Digital Wallet"],
    ["CreditCard", "Credit Card"],
    ["FD", "Fixed Deposit"],
    ["RD", "Recurring Deposit"],
    ["MutualFund", "Mutual Fund"],
    ["Equity", "Equity"],
    ["Investment", "Other Investment"]
];

const LIQUID_TYPES = ["BankAccount", "Savings", "Current", "Salary", "Cash", "Wallet"];

const EMPTY_FORM = {
    accName: "",
    accType: "Savings",
    institutionCode: "",
    institutionName: "",
    accountLast4: "",
    openingBalance: "",
    balanceAlertThreshold: "",
    balanceAlertsEnabled: true
};

const inputStyle = {
    backgroundColor: "var(--bg-app)",
    borderColor: "var(--border-color)",
    color: "var(--text-main)"
};

const inputClass = "w-full rounded-lg border px-3 py-2 text-sm";

const getAccountLabel = (type) => ACCOUNT_TYPES.find(([value]) => value === type)?.[1] || type;

const FormField = ({ label, children }) => (
    <label className="block space-y-1">
        <span className="text-xs font-medium">{label}</span>
        {children}
    </label>
);

const WalletsPage = () => {
    const summary = useDashboardStore((s) => s.financialSummary);
    const fetchDashboardData = useDashboardStore((s) => s.fetchDashboardData);
    const addWallet = useDashboardStore((s) => s.addWallet);
    const editWallet = useDashboardStore((s) => s.editWallet);
    const archiveWallet = useDashboardStore((s) => s.archiveWalletById);
    const busy = useDashboardStore((s) => s.walletMutationLoading);

    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [message, setMessage] = useState("");
    const [formError, setFormError] = useState("");

    const isLiquid = LIQUID_TYPES.includes(form.accType);

    useEffect(() => {
        fetchDashboardData();
    }, [fetchDashboardData]);

    const changeField = (field, value) => setForm((previous) => ({ ...previous, [field]: value }));

    const openCreateForm = () => {
        setEditingId(null);
        setForm({ ...EMPTY_FORM });
        setFormError("");
        setMessage("");
        setFormOpen(true);
    };

    const openEditForm = (wallet) => {
        setEditingId(wallet._id);

        setForm({
            ...EMPTY_FORM,
            accName: wallet.accName,
            accType: wallet.accType,
            balanceAlertsEnabled: wallet.balanceAlertsEnabled,
            balanceAlertThreshold: wallet.balanceAlertThresholdPaise == null ? "" : String(wallet.balanceAlertThresholdPaise / 100)
        });

        setFormError("");
        setMessage("");
        setFormOpen(true);
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        if (busy) return;

        setFormError("");
        setMessage("");

        try {
            const preferences = {
                accName: form.accName.trim(),
                balanceAlertsEnabled: isLiquid && form.balanceAlertsEnabled,
                balanceAlertThreshold: isLiquid && form.balanceAlertThreshold !== "" ? form.balanceAlertThreshold : null
            };

            let result;

            if (editingId) result = await editWallet(editingId, preferences);
            else {
                result = await addWallet({
                    ...preferences,
                    accType: form.accType,
                    institutionCode: form.institutionCode.trim() || null,
                    institutionName: form.institutionName.trim() || null,
                    accountLast4: form.accountLast4.trim() || null,
                    openingBalance: form.openingBalance === "" ? null : form.openingBalance
                });
            }

            if (!result) return;

            setMessage(editingId ? "Account updated successfully." : "Account created successfully.");
            setFormOpen(false);
        } catch (error) {
            setFormError(error.message);
        }
    };

    const handleArchive = async (wallet) => {
        if (busy) return;

        const confirmed = window.confirm(
            `Archive ${wallet.accName}?\n\n` +
            "Its transaction history will be retained, " +
            "but its balance will no longer be included " +
            "in your active financial summary."
        );

        if (!confirmed) return;

        setMessage("");
        setFormError("");

        try {
            const result = await archiveWallet(wallet._id);
            if (result) setMessage("Account archived successfully.");
        } catch (error) {
            setFormError(error.message);
        }
    };

    const institutions = summary?.institutions || [];

    return (
        <AppSidebarShell pageTitle="Your Financial Accounts" pageSubtitle="Manage bank accounts, deposits, cards and investments">
            <FinancialSummary />

            <div className="cf-card flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-lg font-bold">Your accounts</h2>
                    <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                        Automatic account discovery will be available through statement and SMS integration.
                    </p>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={fetchDashboardData} disabled={busy} className="rounded-lg border px-4 py-2 text-xs" style={{ borderColor: "var(--border-color)" }}>
                        Refresh
                    </button>

                    <button type="button" onClick={openCreateForm} disabled={busy} className="cf-btn-primary text-xs">
                        + Add Account Manually
                    </button>
                </div>
            </div>

            {message && <p role="status" className="text-sm text-emerald-600">{message}</p>}
            {!formOpen && formError && <p role="alert" className="text-sm text-red-500">{formError}</p>}

            {summary && institutions.length === 0 && (
                <div className="cf-card space-y-3 text-center">
                    <h3 className="text-lg font-semibold">No financial accounts yet</h3>
                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                        Add an account manually for now. Automatic discovery is under development.
                    </p>
                    <button className="cf-btn-primary text-xs" onClick={openCreateForm}>
                        Add your first account
                    </button>
                </div>
            )}

            <div className="space-y-5">
                {institutions.map((group, index) => (
                    <section key={group.wallets[0]?._id || index} className="cf-card space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--border-color)" }}>
                            <div>
                                <h3 className="text-lg font-bold">{group.institutionName}</h3>
                                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                    {group.wallets.length}{" "}account(s)
                                </p>
                            </div>

                            <div className="text-right">
                                <p className="text-xs">{group.summary.isPartial ? "Known net value" : "Net value"}</p>
                                <p className="text-xl font-bold">
                                    {group.summary.unknownBalanceCount === group.wallets.length ? "Not available" : formatMoney(group.summary.totalNetWorthPaise)}
                                </p>
                            </div>
                        </div>

                        {group.wallets.map((wallet) => (
                            <div key={wallet._id} className="space-y-3 rounded-xl border p-4" style={{ borderColor: "var(--border-color)" }}>
                                <div className="flex flex-wrap justify-between gap-3">
                                    <div>
                                        <h4 className="font-semibold">{wallet.accName}</h4>
                                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                            {getAccountLabel(wallet.accType)}
                                            {wallet.accountLast4 && ` · •••• ${wallet.accountLast4}`}
                                        </p>
                                    </div>

                                    <div className="text-right">
                                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                            {wallet.accType === "CreditCard" ? wallet.curBalancePaise < 0 ? "Credit balance" : "Outstanding balance" : "Current balance"}
                                        </p>
                                        <p className="text-xl font-bold">
                                            {formatMoney(wallet.accType === "CreditCard" && wallet.curBalancePaise < 0 ? Math.abs(wallet.curBalancePaise) : wallet.curBalancePaise)}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex flex-wrap gap-2 text-xs">
                                    <span className="cf-badge-accent">{wallet.discoverySource}</span>
                                    <span className="cf-badge-accent">{wallet.balanceStatus}</span>
                                    {wallet.isLowBalance && <span className="font-semibold text-red-500">Low balance</span>}
                                </div>

                                {LIQUID_TYPES.includes(wallet.accType) && (
                                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                        {wallet.balanceAlertsEnabled ? `Alert threshold: ${formatMoney(wallet.effectiveThresholdPaise)}` : "Balance alerts disabled"}
                                        {wallet.balanceAlertsEnabled && wallet.balanceAlertThresholdPaise == null && " · Profile default"}
                                    </p>
                                )}

                                {wallet.balanceAsOf && (
                                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                        Balance as of{" "}{new Date(wallet.balanceAsOf).toLocaleString("en-IN")}
                                    </p>
                                )}

                                <div className="flex flex-wrap justify-end gap-3">
                                    <button type="button" disabled={busy} onClick={() => openEditForm(wallet)} className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                                        Edit preferences
                                    </button>

                                    <button type="button" disabled={busy} onClick={() => handleArchive(wallet)} className="text-xs font-semibold text-red-500">
                                        Archive
                                    </button>
                                </div>
                            </div>
                        ))}
                    </section>
                ))}
            </div>

            {formOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                    <div role="dialog" aria-modal="true" aria-labelledby="wallet-form-title"
                        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6"
                        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-color)" }}>

                        <h2 id="wallet-form-title" className="mb-4 text-lg font-bold">
                            {editingId ? "Edit Account Preferences" : "Add Financial Account"}
                        </h2>

                        <form onSubmit={handleSubmit} className="space-y-4">
                            <FormField label="Account name">
                                <input required maxLength={100} className={inputClass} style={inputStyle} value={form.accName} onChange={(e) => changeField("accName", e.target.value)} />
                            </FormField>

                            {!editingId && (
                                <>
                                    <FormField label="Account type">
                                        <select className={inputClass} style={inputStyle} value={form.accType} onChange={(e) => {
                                            const type = e.target.value;
                                            setForm((previous) => ({ ...previous, accType: type, balanceAlertsEnabled: LIQUID_TYPES.includes(type) }));
                                        }}>
                                            {ACCOUNT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                        </select>
                                    </FormField>

                                    <FormField label="Institution name (optional)">
                                        <input maxLength={100} className={inputClass} style={inputStyle} placeholder="State Bank of India" value={form.institutionName} onChange={(e) => changeField("institutionName", e.target.value)} />
                                    </FormField>

                                    <FormField label="Institution code (optional)">
                                        <input maxLength={50} className={inputClass} style={inputStyle} placeholder="SBI" value={form.institutionCode} onChange={(e) => changeField("institutionCode", e.target.value.toUpperCase())} />
                                    </FormField>

                                    <FormField label="Last four account digits (optional)">
                                        <input inputMode="numeric" maxLength={4} pattern="[0-9]{4}" className={inputClass} style={inputStyle} value={form.accountLast4} onChange={(e) => changeField("accountLast4", e.target.value.replace(/\D/g, "").slice(0, 4))} />
                                    </FormField>

                                    <FormField label={form.accType === "CreditCard" ? "Outstanding amount (₹)" : "Opening balance (₹)"}>
                                        <input type="number" step="0.01" className={inputClass} style={inputStyle} placeholder="Leave blank if unknown" value={form.openingBalance} onChange={(e) => changeField("openingBalance", e.target.value)} />
                                    </FormField>

                                    {form.accType === "CreditCard" && (
                                        <p className="text-xs">Enter outstanding debt as positive and excess credit as negative.</p>
                                    )}
                                </>
                            )}

                            {isLiquid && (
                                <>
                                    <label className="flex items-center gap-2 text-sm">
                                        <input type="checkbox" checked={form.balanceAlertsEnabled} onChange={(e) => changeField("balanceAlertsEnabled", e.target.checked)} />
                                        Enable low-balance alerts
                                    </label>

                                    {form.balanceAlertsEnabled && (
                                        <FormField label="Custom alert threshold (₹)">
                                            <input type="number" min="0" step="0.01" className={inputClass} style={inputStyle} placeholder="Leave blank to use profile default" value={form.balanceAlertThreshold} onChange={(e) => changeField("balanceAlertThreshold", e.target.value)} />
                                        </FormField>
                                    )}
                                </>
                            )}

                            {formError && <p role="alert" className="text-xs text-red-500">{formError}</p>}

                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" disabled={busy} onClick={() => setFormOpen(false)} className="rounded-lg border px-4 py-2 text-xs" style={{ borderColor: "var(--border-color)" }}>
                                    Cancel
                                </button>

                                <button type="submit" disabled={busy} className="cf-btn-primary text-xs">
                                    {busy ? "Saving..." : editingId ? "Save Changes" : "Create Account"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </AppSidebarShell>
    );
};

export default WalletsPage;