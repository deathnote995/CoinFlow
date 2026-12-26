import { create } from "zustand";
import {
  fetchWalletSummary,
  createWallet,
  archiveWallet,
  updateWallet,
} from "../services/walletApi.js";

import { createManualTransaction, createTransfer } from "../services/transactionApi.js";

import { resolveTransactionReview } from "../services/transactionReviewApi.js";

let financialSessionVersion = 0
let financialRequestId = 0

const MAX_FAMILY_MEMBERS = 5;

export function computeDateBounds(dateRange) {
  const ref = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (dateRange.preset === "this-month") {
    return { start: `${ref.getFullYear()}-${pad(ref.getMonth() + 1)}-01`, end: fmt(ref) };
  }
  if (dateRange.preset === "last-30") {
    const start = new Date(ref);
    start.setDate(start.getDate() - 30);
    return { start: fmt(start), end: fmt(ref) };
  }
  if (dateRange.preset === "last-90") {
    const start = new Date(ref);
    start.setDate(start.getDate() - 90);
    return { start: fmt(start), end: fmt(ref) };
  }
  if (dateRange.preset === "custom") {
    return {
      start: dateRange.startDate || "2000-01-01",
      end: dateRange.endDate || "2099-12-31",
    };
  }
  return { start: "2000-01-01", end: "2099-12-31" };
}

export const useDashboardStore = create((set, get) => ({
  maxFamilyMembers: MAX_FAMILY_MEMBERS,

  // Populated dynamically when user logs in / registers / loads profile from API
  currentUser: {
    id: null,
    name: "",
    email: "",
    phNumber: "",
  },

  accountPlan: "individual", // "individual" | "family"
  dashboardView: "personal", // "personal" | "family"

  // Populated dynamically from backend family group
  familyMembers: [],

  wallets: [],
  transactions: [],
  loading: false,
  error: null,
  financialSummary: null,
  ledgerRevision: 0,
  pendingTransaction: null,
  transactionMutationLoading: false,
  walletsLoaded: false,
  walletMutationLoading: false,
  maximizedChartId: null,

  dateRange: {
    preset: "all",
    startDate: "",
    endDate: "",
  },

  resetDashboard: () => {
    financialSessionVersion += 1
    financialRequestId += 1
    set({
      financialSummary: null,
      ledgerRevision: 0,
      pendingTransaction: null,
      transactionMutationLoading: false,
      walletsLoaded: false,
      walletMutationLoading: false,

      currentUser: {
        id: null,
        name: '',
        email: '',
        phNumber: ''
      },

      accountPlan: 'individual',
      dashboardView: 'personal',

      familyMembers: [],
      wallets: [],
      transactions: [],

      loading: false,
      error: null,
      maximizedChartId: null,

      dateRange: {
        preset: 'all',
        startDate: '',
        endDate: ''
      }
    })
  },

  setCurrentUser: (user) =>
    set({
      currentUser: user || { id: null, name: "", email: "" },
      accountPlan: user?.accountPlan || "individual",
      dashboardView: user?.accountPlan === "family" ? "family" : "personal",
    }),

  setFamilyMembers: (members) => set({ familyMembers: Array.isArray(members) ? members : [] }),

  setDashboardView: (view) => {
    if (get().accountPlan !== "family" && view === "family") return;
    set({ dashboardView: view });
  },

  setPreset: (preset) =>
    set((state) => ({
      dateRange: { ...state.dateRange, preset },
    })),

  setCustomDates: (startDate, endDate) =>
    set({
      dateRange: { preset: "custom", startDate, endDate },
    }),

  setMaximizedChartId: (id) => set({ maximizedChartId: id }),

  upgradeToFamilyWithMembers: (newMembersList) => {
    const owner = get().currentUser;
    const cleaned = (newMembersList || [])
      .map((m, idx) => ({
        id: m.id || `member-${idx + 1}`,
        name: (m.name || "").trim(),
        email: (m.email || "").trim(),
        role: "Member",
      }))
      .filter((m) => m.name && m.email);

    if (cleaned.length < 1) {
      return { ok: false, message: "Add at least one family member to upgrade to Family Plan." };
    }

    const ownerEntry = {
      id: owner?.id || "owner",
      name: owner?.name || "Account Owner",
      email: owner?.email || "",
      role: "Owner",
    };

    set({
      accountPlan: "family",
      dashboardView: "family",
      familyMembers: [ownerEntry, ...cleaned].slice(0, MAX_FAMILY_MEMBERS),
    });
    return { ok: true };
  },

  addFamilyMember: ({ name, email }) => {
    const { accountPlan, familyMembers } = get();
    if (accountPlan !== "family") return { ok: false, message: "Upgrade to Family Plan first." };
    if (familyMembers.length >= MAX_FAMILY_MEMBERS) {
      return { ok: false, message: `Maximum ${MAX_FAMILY_MEMBERS} members allowed.` };
    }
    if (!name.trim() || !email.trim()) {
      return { ok: false, message: "Name and email are required." };
    }

    set({
      familyMembers: [
        ...familyMembers,
        {
          id: `member-${familyMembers.length + 1}`,
          name: name.trim(),
          email: email.trim(),
          role: "Member",
        },
      ],
    });
    return { ok: true };
  },

  removeFamilyMember: (memberId) => {
    const { familyMembers, currentUser } = get();
    if (currentUser?.id && memberId === currentUser.id && familyMembers.length > 1) {
      return { ok: false, message: "Owner cannot be removed while other members remain." };
    }
    const remaining = familyMembers.filter((m) => m.id !== memberId);
    if (remaining.length <= 1) {
      const soloList =
        remaining.length === 1
          ? remaining
          : currentUser?.id
            ? [{ ...currentUser, role: "Owner" }]
            : [];
      set({
        familyMembers: soloList,
        accountPlan: "individual",
        dashboardView: "personal",
      });
      return { ok: true, downgraded: true };
    }
    set({ familyMembers: remaining });
    return { ok: true, downgraded: false };
  },

  fetchDashboardData: async (options = {}) => {
    if (!get().currentUser?.id) return false;
    if (get().loading && !options.force) return false;
    const sessionVersion = financialSessionVersion;
    const requestId = ++financialRequestId;

    set({ loading: true, error: null });

    try {
      const response = await fetchWalletSummary();

      if (sessionVersion !== financialSessionVersion || requestId !== financialRequestId)
        return false;
      if (!response?.success || !Array.isArray(response.data?.allAssets))
        throw new Error("Invalid financial summary response.");

      set({
        wallets: response.data.allAssets,
        financialSummary: response.data,
        walletsLoaded: true,
        loading: false,
        error: null
      });

      return true;
    } catch (error) {
      if (sessionVersion !== financialSessionVersion || requestId !== financialRequestId)
        return false;

      set({ loading: false, error: error.message || "Unable to retrieve financial data." });

      return false;
    }
  },

  // Keep the exact original payload and UUID after an uncertain transport error.
  submitLedgerEntry: async (entry) => {
    if (!get().currentUser?.id || get().transactionMutationLoading)
      throw new Error("Another operation is in progress or your session has ended.");

    const pending = get().pendingTransaction;
    if (pending && entry)
      throw new Error("Resolve the previous request before recording another transaction.");

    const request = pending || entry;
    if (!request) throw new Error("No transaction to retry.");

    const sessionVersion = financialSessionVersion;
    set({ pendingTransaction: request, transactionMutationLoading: true });

    try {
      const result = request.kind === "transfer"
        ? await createTransfer(request.payload)
        : await createManualTransaction(request.payload);

      if (sessionVersion !== financialSessionVersion) return null;
      if (!result || typeof result.duplicate !== "boolean")
        throw new Error("Unexpected response. The operation may have been saved.");

      // The write succeeded. A failing refresh must never turn it into a failed write.
      set((state) => ({ pendingTransaction: null, ledgerRevision: state.ledgerRevision + 1 }));
      const refreshed = await get().fetchDashboardData({ force: true });
      if (sessionVersion !== financialSessionVersion) return null;
      return { result, refreshed };
    } catch (error) {
      if (sessionVersion !== financialSessionVersion) return null;
      // Only known rejection statuses allow starting a new request automatically.
      if ([400, 401, 403, 404, 409, 422].includes(error.status)) {
        set({ pendingTransaction: null });
      }
      throw error;
    } finally {
      if (sessionVersion === financialSessionVersion)
        set({ transactionMutationLoading: false });
    }
  },

  discardPendingTransaction: () => {
    if (!get().transactionMutationLoading) set({ pendingTransaction: null });
  },

  submitLedgerReview: async (transactionId, payload) => {
    if (!get().currentUser?.id || get().transactionMutationLoading || get().pendingTransaction)
      throw new Error("Finish the previous transaction operation first.");
    const sessionVersion = financialSessionVersion;
    set({ transactionMutationLoading: true });
    try {
      const result = await resolveTransactionReview(transactionId, payload);
      if (sessionVersion !== financialSessionVersion) return null;
      set(state => ({ ledgerRevision: state.ledgerRevision + 1 }));
      const refreshed = await get().fetchDashboardData({ force: true });
      if (sessionVersion !== financialSessionVersion) return null;
      return { result, refreshed };
    } catch(error) {
      if (sessionVersion !== financialSessionVersion) return null;
      throw error;
    } finally {
      if (sessionVersion === financialSessionVersion)
        set({ transactionMutationLoading: false });
    }
  },

  // Old mock-data table must not submit an incompatible payload.
  addTransaction: async () => {
    throw new Error("Record transactions from the Transactions page.");
  },

  addWallet: (payload) => {

    return get().runWalletMutation(
      () => createWallet(payload)
    );
  },

  editWallet: (walletId, payload) => {

    return get().runWalletMutation(
      () => updateWallet(walletId, payload)
    );
  },

  archiveWalletById: (walletId) => {

    return get().runWalletMutation(
      () => archiveWallet(walletId)
    );
  },

  runWalletMutation: async (operation) => {
    if (get().walletMutationLoading)
      throw new Error("Another wallet operation is in progress.");

    const sessionVersion = financialSessionVersion;
    set({ walletMutationLoading: true, error: null });

    try {
      const response = await operation();

      if (sessionVersion !== financialSessionVersion)
        return null;
      if (!response?.success)
        throw new Error(response?.message || "Wallet operation failed.");

      await get().fetchDashboardData({ force: true });

      if (sessionVersion !== financialSessionVersion)
        return null;

      return response.data;
    } catch (error) {
      if (sessionVersion === financialSessionVersion)
        set({ error: error.message });

      throw error;
    } finally {
      if (sessionVersion === financialSessionVersion)
        set({ walletMutationLoading: false });
    }
  },
}));
