
import { useState } from "react";
import { Link } from "react-router-dom";

import AppSidebarShell from "../layout/AppSidebarShell";

import { useDashboardStore } from "../../store/useDashboardStore.js";
import { useAuthStore } from "../../store/useAuthStore.js";
import { updateUserProfile } from "../../services/authApi.js";
import { useFinancialRefresh } from "../../hooks/useFinancialRefresh.js";
import { profileWalletDetails } from "../../utils/profileWallet.js";

const ProfileSettingsPage = () => {

  // Authenticated user

  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);


  // Existing dashboard state

  const accountPlan = useDashboardStore((s) => s.accountPlan);
  const wallets = useDashboardStore((s) => s.wallets);

  const walletsLoaded = useDashboardStore((s) => s.walletsLoaded);
  const walletsLoading = useDashboardStore((s) => s.loading);
  const walletError = useDashboardStore((s) => s.error);
  const refreshWallets = useDashboardStore((s) => s.fetchDashboardData);

  useFinancialRefresh();


  // Profile editing state

  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    balanceAlertThreshold: ""
  });


  // Open profile editor

  const handleEditProfile = () => {

    setFormData({
      name: user?.name || "",
      phone: user?.phone || "",
      balanceAlertThreshold:
        user?.balanceAlertThreshold ?? 500
    });

    setErrorMsg("");
    setSuccessMsg("");
    setIsEditing(true);

  };


  // Handle form changes

  const handleChange = (e) => {

    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value
    }));

  };


  // Cancel editing

  const handleCancel = () => {

    if (loading) return;

    setIsEditing(false);
    setErrorMsg("");
    setSuccessMsg("");

  };


  // Save updated profile

  const handleSaveProfile = async (e) => {

    e.preventDefault();

    if (loading) return;

    setErrorMsg("");
    setSuccessMsg("");

    const name = formData.name.trim();
    const phone = formData.phone.trim();

    const threshold = Number(
      formData.balanceAlertThreshold
    );


    // Validate name

    if (!name || name.length > 100) {

      setErrorMsg("Please enter a valid name.");
      return;

    }


    // Validate phone number

    if (phone && !/^[6-9]\d{9}$/.test(phone)) {

      setErrorMsg(
        "Please enter a valid 10-digit mobile number."
      );

      return;

    }


    // Validate balance alert threshold

    if (
      String(formData.balanceAlertThreshold).trim() === "" ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 1000000000
    ) {

      setErrorMsg(
        "Please enter a valid balance alert threshold."
      );

      return;

    }


    setLoading(true);

    try {

      const response = await updateUserProfile({
        name,
        phone,
        balanceAlertThreshold: threshold
      });


      // Do not restore a session if the user logged out
      // while the profile request was in progress.

      const authState = useAuthStore.getState();

      if (
        authState.status !== "authenticated" ||
        authState.user?.id !== response.data.id
      ) {
        return;
      }


      // Synchronize auth and dashboard stores

      setSession(response.data);

      setSuccessMsg(response.message);
      setIsEditing(false);


    } catch (error) {

      setErrorMsg(error.message);

    } finally {

      setLoading(false);

    }

  };


  // Shared input styling

  const inputStyle = {
    backgroundColor: "var(--bg-app)",
    borderColor: "var(--border-color)",
    color: "var(--text-main)"
  };

  const inputClass =
    "w-full rounded-lg border px-3.5 py-2.5 " +
    "text-sm outline-none focus:ring-2 " +
    "focus:ring-orange-500 disabled:opacity-60";


  return (

    <AppSidebarShell
      pageTitle="Profile & Plan Settings"
      pageSubtitle="Account profile, plan status, and linked wallet overview"
    >

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">


        {/* Account Details */}

        <div className="cf-card space-y-4 text-sm">

          <div className="flex items-center justify-between">

            <span className="cf-badge-accent">
              Profile
            </span>

            {!isEditing && (

              <button
                type="button"
                onClick={handleEditProfile}
                style={{ color: "var(--accent)" }}
                className="cursor-pointer text-xs font-semibold hover:underline"
              >
                Edit Profile
              </button>

            )}

          </div>


          <h2 className="text-lg font-bold">
            Account Details
          </h2>


          {/* Success and error messages */}

          {successMsg && (

            <p
              role="status"
              className="rounded-lg bg-green-500/10 p-2 text-xs font-medium text-green-500"
            >
              {successMsg}
            </p>

          )}

          {errorMsg && (

            <p
              role="alert"
              className="rounded-lg bg-red-500/10 p-2 text-xs font-medium text-red-500"
            >
              {errorMsg}
            </p>

          )}


          {/* Read-only profile */}

          {!isEditing && (

            <div className="space-y-3">

              <p>
                <strong style={{ color: "var(--text-muted)" }}>
                  Name:
                </strong>{" "}
                {user?.name || "—"}
              </p>

              <p>
                <strong style={{ color: "var(--text-muted)" }}>
                  Email:
                </strong>{" "}
                {user?.email || "—"}
              </p>

              <p>
                <strong style={{ color: "var(--text-muted)" }}>
                  Email Status:
                </strong>{" "}

                <span className={
                  user?.isEmailVerified
                    ? "font-medium text-green-500"
                    : "font-medium text-orange-500"
                }>
                  {user?.isEmailVerified
                    ? "Verified"
                    : "Not verified"}
                </span>
              </p>

              <p>
                <strong style={{ color: "var(--text-muted)" }}>
                  Phone Number:
                </strong>{" "}
                {user?.phone || "Not provided"}
              </p>

              <p>
                <strong style={{ color: "var(--text-muted)" }}>
                  Plan:
                </strong>{" "}
                <span className="uppercase">
                  {accountPlan}
                </span>
              </p>


              {/* Balance alert preference */}

              <div
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-color)"
                }}
                className="mt-4 rounded-xl border p-3.5"
              >

                <p
                  style={{ color: "var(--text-muted)" }}
                  className="text-xs font-medium"
                >
                  Balance Alert Threshold
                </p>

                <p
                  style={{ color: "var(--accent)" }}
                  className="mt-1 text-xl font-bold"
                >
                  ₹{Number(
                    user?.balanceAlertThreshold ?? 500
                  ).toLocaleString("en-IN")}
                </p>

                <p
                  style={{ color: "var(--text-muted)" }}
                  className="mt-1 text-[11px]"
                >
                  Default low balance threshold for eligible wallets.
                  A paired Android companion can send alerts when supported
                  SMS updates indicate a low balance.
                </p>

              </div>

            </div>

          )}


          {/* Editable profile */}

          {isEditing && (

            <form
              onSubmit={handleSaveProfile}
              className="space-y-4"
            >

              {/* Full name */}

              <div>

                <label
                  htmlFor="profile-name"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Full Name
                </label>

                <input
                  id="profile-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={100}
                  disabled={loading}
                  value={formData.name}
                  onChange={handleChange}
                  style={inputStyle}
                  className={inputClass}
                />

              </div>


              {/* Email - read only */}

              <div>

                <label
                  htmlFor="profile-email"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Email Address
                </label>

                <input
                  id="profile-email"
                  type="email"
                  value={user?.email || ""}
                  readOnly
                  style={inputStyle}
                  className={`${inputClass} opacity-60`}
                />

                <p
                  style={{ color: "var(--text-muted)" }}
                  className="mt-1 text-xs"
                >
                  Registered email cannot currently be changed.
                </p>

              </div>


              {/* Phone number */}

              <div>

                <label
                  htmlFor="profile-phone"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Phone Number
                </label>

                <input
                  id="profile-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  disabled={loading}
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      phone: e.target.value.replace(/\D/g, "")
                    }))
                  }
                  placeholder="Enter mobile number"
                  style={inputStyle}
                  className={inputClass}
                />

              </div>


              {/* Balance alert threshold */}

              <div>

                <label
                  htmlFor="profile-threshold"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Balance Alert Threshold (₹)
                </label>

                <input
                  id="profile-threshold"
                  name="balanceAlertThreshold"
                  type="number"
                  min="0"
                  max="1000000000"
                  step="0.01"
                  required
                  disabled={loading}
                  value={formData.balanceAlertThreshold}
                  onChange={handleChange}
                  style={inputStyle}
                  className={inputClass}
                />

                <p
                  style={{ color: "var(--text-muted)" }}
                  className="mt-1 text-xs"
                >
                  Set your preferred default low balance
                  threshold. You will be able to configure
                  individual wallet thresholds later.
                </p>

              </div>


              {/* Save and cancel */}

              <div className="flex gap-3">

                <button
                  type="submit"
                  disabled={loading}
                  className="cf-btn-primary flex-1 cursor-pointer py-2.5 text-sm disabled:opacity-60"
                >
                  {loading ? "Saving..." : "Save Changes"}
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCancel}
                  style={{
                    borderColor: "var(--border-color)",
                    color: "var(--text-main)"
                  }}
                  className="cursor-pointer rounded-lg border px-4 py-2.5 text-sm disabled:opacity-60"
                >
                  Cancel
                </button>

              </div>

            </form>

          )}

        </div>


        {/* Existing Plan Action card */}

        <div className="cf-card flex flex-col justify-between space-y-4">

          <div>

            <span className="cf-badge-accent">
              Plan Action
            </span>

            <h2 className="mt-2 text-lg font-bold">

              Individual account

            </h2>

            <p
              style={{ color: "var(--text-muted)" }}
              className="mt-1 text-xs"
            >

              Family sharing is planned but not active in this release. Your accounts
              and transactions remain private to your own CoinFlow account.

            </p>

          </div>

          <Link
            to="/family"
            className="cf-btn-primary inline-block w-fit text-xs"
          >

            View family plan roadmap →

          </Link>

        </div>

      </div>


      {/* Existing Wallet Overview */}

      <div className="cf-card space-y-4">

        <div className="flex items-center justify-between">

          <div>

            <h2 className="text-lg font-bold">
              Wallet Details
            </h2>

            <p
              style={{ color: "var(--text-muted)" }}
              className="text-xs"
            >
              Quick look at your active wallets
            </p>

          </div>

          <Link
            to="/wallets"
            style={{ color: "var(--accent)" }}
            className="text-xs font-semibold hover:underline"
          >
            Manage Wallets →
          </Link>

        </div>


        {walletError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            style={{ borderColor: "var(--border-color)" }}>
            <span className="text-red-500">{walletError}{walletsLoaded ? " Showing the last loaded balances." : ""}</span>
            {!walletsLoading && (
              <button type="button" className="cf-btn-primary text-xs" onClick={() => refreshWallets({ force: true })}>Retry</button>
            )}
          </div>
        )}

        {!walletsLoaded ? (
          <p role="status" className="rounded-xl border border-dashed p-6 text-center text-sm"
            style={{ borderColor: "var(--border-color)", color: "var(--text-muted)" }}>
            {walletError ? "Unable to load accounts." : "Loading your accounts…"}
          </p>
        ) : wallets.length === 0 ? (

          <div
            style={{
              borderColor: "var(--border-color)",
              color: "var(--text-muted)"
            }}
            className="rounded-xl border border-dashed p-6 text-center text-sm"
          >
            No wallet information available.
          </div>

        ) : (

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">

            {wallets.map(profileWalletDetails).map((w) => (

              <div
                key={w.id}
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-color)"
                }}
                className="rounded-xl border p-3.5"
              >

                <p className="text-xs font-semibold">
                  {w.name}
                </p>

                <p style={{ color: "var(--text-muted)" }} className="mt-1 text-[11px]">
                  {w.type}{w.last4 ? ` · •••• ${w.last4}` : ""}
                </p>
                <p style={{ color: "var(--text-muted)" }} className="mt-3 text-[11px]">
                  {w.balanceLabel}
                </p>
                <p className="text-lg font-bold break-words">{w.balance}</p>
                {w.status && (
                  <p style={{ color: "var(--text-muted)" }} className="mt-1 text-[11px] capitalize">
                    {w.status.toLowerCase()}
                  </p>
                )}
                {w.availableBalance && (
                  <div className="mt-2 border-t pt-2 text-xs" style={{ borderColor: "var(--border-color)" }}>
                    <p style={{ color: "var(--text-muted)" }}>Bank-reported available (SMS)</p>
                    <p className="font-semibold">{w.availableBalance}</p>
                  </div>
                )}

              </div>

            ))}

          </div>

        )}

      </div>

    </AppSidebarShell>

  );

};

export default ProfileSettingsPage;
