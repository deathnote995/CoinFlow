import { useState } from "react";

const border = {
    borderColor: "var(--border-color)"
};

const muted = {
    color: "var(--text-muted)"
};

const inputStyle = {
    backgroundColor: "var(--bg-app)",
    borderColor: "var(--border-color)"
};

const BANK_ACCOUNT_TYPES = [
    { value: "BankAccount", label: "Bank account" },
    { value: "Savings", label: "Savings account" },
    { value: "Current", label: "Current account" },
    { value: "Salary", label: "Salary account" }
];

const STATUS_MESSAGES = {

    EXISTING_ACCOUNT:
        "A possible matching account was found.",

    NEW_ACCOUNT:
        "A new financial account has been detected.",

    AMBIGUOUS_MATCH:
        "Multiple accounts match this statement. Select the correct account.",

    ARCHIVED_MATCH:
        "A matching archived account exists. Review your archived accounts before creating another account.",

    INSUFFICIENT_IDENTITY:
        "The statement does not contain enough information to identify an account automatically."

};

export default function StatementAccountConfirmation({
    discovery,
    onConfirm,
    onReset,
    confirmedSelection
}) {

    const candidates = discovery.candidates ?? [];

    const archivedCandidates =
        discovery.archivedCandidates ?? [];

    const proposal = discovery.proposedWallet;

    const canCreate =
        Boolean(proposal) &&
        discovery.status === "NEW_ACCOUNT";

    const [mode, setMode] = useState(
        canCreate ? "CREATE_NEW" : "USE_EXISTING"
    );

    const [walletId, setWalletId] = useState(
        discovery.recommendedWalletId ?? ""
    );

    const [accName, setAccName] = useState(
        proposal?.accName ?? ""
    );

    const [accType, setAccType] = useState(
        proposal?.accType ?? "BankAccount"
    );

    const [acknowledged, setAcknowledged] =
        useState(false);

    const [error, setError] = useState("");

    function clearConfirmation() {

        setAcknowledged(false);
        setError("");
        onReset?.();

    }

    function confirmAccount() {

        setError("");

        if (!acknowledged) {

            setError(
                "Please confirm that this statement belongs to the selected account."
            );

            return;

        }

        if (mode === "USE_EXISTING") {

            const selected = candidates.find(
                wallet =>
                    wallet.walletId === walletId &&
                    wallet.isActive === true
            );

            if (!selected) {

                setError(
                    "Select a valid active account."
                );

                return;

            }

            onConfirm({

                action: "USE_EXISTING",

                walletId: selected.walletId,

                accName: selected.accName

            });

            return;

        }

        if (mode === "CREATE_NEW") {

            if (!canCreate) {

                setError(
                    "A new account cannot be created for this statement yet."
                );

                return;

            }

            if (
                !accName.trim() ||
                accName.trim().length > 100
            ) {

                setError(
                    "Enter a valid account name."
                );

                return;

            }

            if (
                !BANK_ACCOUNT_TYPES.some(
                    type => type.value === accType
                )
            ) {

                setError("Invalid account type.");

                return;

            }

            onConfirm({

                action: "CREATE_NEW",

                accName: accName.trim(),

                accType,

                institutionCode:
                    proposal.institutionCode,

                institutionName:
                    proposal.institutionName,

                accountLast4:
                    proposal.accountLast4

            });

        }

    }

    return (

        <div
            className="space-y-4 rounded-xl border p-4"
            style={border}
        >

            <div>

                <h3 className="text-sm font-bold">
                    Confirm financial account
                </h3>

                <p
                    className="mt-1 text-xs"
                    style={muted}
                >
                    {STATUS_MESSAGES[discovery.status]
                        ?? "Account confirmation required."}
                </p>

            </div>

            {discovery.institutionCode && (

                <div
                    className="space-y-1 rounded-lg border p-3"
                    style={border}
                >

                    <p className="text-sm font-semibold">

                        {discovery.institutionName ||
                            discovery.institutionCode}

                    </p>

                    <p
                        className="text-xs"
                        style={muted}
                    >

                        {discovery.accountLast4
                            ? `Account ending •••• ${discovery.accountLast4}`
                            : "Account number not identified"}

                    </p>

                </div>

            )}

            {archivedCandidates.length > 0 && (

                <div className="space-y-2 rounded-lg border border-amber-500/40 p-3">

                    <p className="text-sm font-semibold text-amber-600">
                        Archived accounts detected
                    </p>

                    {archivedCandidates.map(wallet => (

                        <p
                            key={wallet.walletId}
                            className="text-xs"
                        >
                            {wallet.accName}
                            {" · "}
                            {wallet.accountLast4
                                ? `•••• ${wallet.accountLast4}`
                                : "Account digits unavailable"}
                        </p>

                    ))}

                    <p className="text-xs" style={muted}>
                        Archived accounts cannot receive
                        statement imports.
                    </p>

                </div>

            )}

            {candidates.length > 0 && (

                <label className="flex items-center gap-2 text-sm">

                    <input
                        type="radio"
                        name="statementAccountMode"
                        checked={mode === "USE_EXISTING"}
                        onChange={() => {

                            setMode("USE_EXISTING");
                            clearConfirmation();

                        }}
                    />

                    Use an existing financial account

                </label>

            )}

            {mode === "USE_EXISTING" &&
                candidates.length > 0 && (

                <div className="space-y-2">

                    {candidates.map(wallet => (

                        <label
                            key={wallet.walletId}
                            className="flex cursor-pointer items-center gap-3 rounded-lg border p-3"
                            style={border}
                        >

                            <input
                                type="radio"
                                name="statementWallet"
                                checked={
                                    walletId === wallet.walletId
                                }
                                onChange={() => {

                                    setWalletId(wallet.walletId);
                                    clearConfirmation();

                                }}
                            />

                            <div>

                                <p className="text-sm font-semibold">
                                    {wallet.accName}
                                </p>

                                <p
                                    className="text-xs"
                                    style={muted}
                                >

                                    {wallet.accType}

                                    {wallet.accountLast4
                                        ? ` · •••• ${wallet.accountLast4}`
                                        : ""}

                                </p>

                            </div>

                        </label>

                    ))}

                </div>

            )}

            {canCreate && (

                <label className="flex items-center gap-2 text-sm">

                    <input
                        type="radio"
                        name="statementAccountMode"
                        checked={mode === "CREATE_NEW"}
                        onChange={() => {

                            setMode("CREATE_NEW");
                            clearConfirmation();

                        }}
                    />

                    Automatically create a financial account

                </label>

            )}

            {mode === "CREATE_NEW" && canCreate && (

                <div className="space-y-3">

                    <label className="block space-y-1">

                        <span className="text-xs font-semibold">
                            Suggested account name
                        </span>

                        <input
                            type="text"
                            maxLength={100}
                            value={accName}
                            onChange={event => {

                                setAccName(event.target.value);
                                clearConfirmation();

                            }}
                            className="w-full rounded-lg border p-3 text-sm"
                            style={inputStyle}
                        />

                    </label>

                    <label className="block space-y-1">

                        <span className="text-xs font-semibold">
                            Account type
                        </span>

                        <select
                            value={accType}
                            onChange={event => {

                                setAccType(event.target.value);
                                clearConfirmation();

                            }}
                            className="w-full rounded-lg border p-3 text-sm"
                            style={inputStyle}
                        >

                            {BANK_ACCOUNT_TYPES.map(type => (

                                <option
                                    key={type.value}
                                    value={type.value}
                                >
                                    {type.label}
                                </option>

                            ))}

                        </select>

                    </label>

                    <p className="text-xs" style={muted}>
                        The account will be created when
                        statement import becomes available.
                        No balance will be assigned yet.
                    </p>

                </div>

            )}

            {!canCreate && candidates.length === 0 && (

                <p className="text-sm text-amber-600">

                    No eligible active account is available.
                    Review your financial accounts before
                    continuing.

                </p>

            )}

            {(canCreate || candidates.length > 0) && (

                <>

                    <label className="flex items-start gap-2 text-xs">

                        <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={acknowledged}
                            onChange={event => {

                                setAcknowledged(
                                    event.target.checked
                                );

                                onReset?.();
                                setError("");

                            }}
                        />

                        I confirm that this statement belongs
                        to the selected financial account.

                    </label>

                    <button
                        type="button"
                        disabled={
                            !acknowledged ||
                            Boolean(confirmedSelection) ||
                            (
                                mode === "USE_EXISTING" &&
                                !walletId
                            )
                        }
                        onClick={confirmAccount}
                        className="cf-btn-primary text-xs disabled:opacity-50"
                    >

                        {confirmedSelection
                            ? "Account confirmed"
                            : "Confirm account selection"}

                    </button>

                </>

            )}

            {error && (

                <p
                    role="alert"
                    className="text-xs text-red-500"
                >
                    {error}
                </p>

            )}

            {confirmedSelection && (

                <div
                    role="status"
                    className="space-y-1 rounded-lg border border-emerald-500/40 p-3"
                >

                    <p className="text-sm font-semibold text-emerald-600">
                        Account selection confirmed
                    </p>

                    <p className="text-xs">
                        {confirmedSelection.accName}
                    </p>

                    <p className="text-xs" style={muted}>
                        Selection is temporary.
                        No wallet or transaction has been
                        created. No balance has been modified.
                    </p>

                </div>

            )}

        </div>

    );

}