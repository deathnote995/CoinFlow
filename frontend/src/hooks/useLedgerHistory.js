import { useEffect, useState } from "react";
import { fetchTransactionHistory } from "../services/transactionApi.js";
import { useDashboardStore } from "../store/useDashboardStore.js";

export function useLedgerHistory(filters) {
  const userId = useDashboardStore(s => s.currentUser?.id);
  const revision = useDashboardStore(s => s.ledgerRevision);
  const key = JSON.stringify(filters);
  const [state, setState] = useState({ key: "", data: null, error: "", loading: true });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let controller;
    let running = false;
    const refresh = async () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      controller = new AbortController();
      setState(previous => ({
        key, userId, data: previous.key === key && previous.userId === userId ? previous.data : null,
        error: "", loading: true
      }));
      try {
        const response = await fetchTransactionHistory(JSON.parse(key), controller.signal);
        if (!response?.success || !Array.isArray(response.data))
          throw new Error("Invalid transaction history response.");
        if (active) setState({ key, userId, data: response, error: "", loading: false });
      } catch (error) {
        if (active) setState(previous => ({ ...previous, error: error.message || "Unable to load transactions.", loading: false }));
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [key, userId, revision, reload]);

  const current = state.key === key && state.userId === userId;
  return {
    data: current ? state.data : null,
    error: current ? state.error : "",
    loading: !current || state.loading,
    refresh: () => setReload(n => n + 1)
  };
}
