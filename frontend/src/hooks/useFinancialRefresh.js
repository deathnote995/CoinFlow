import { useEffect } from "react";
import { useDashboardStore } from "../store/useDashboardStore.js";

export function useFinancialRefresh() {
  const userId = useDashboardStore(s => s.currentUser?.id);
  const fetchDashboardData = useDashboardStore(s => s.fetchDashboardData);

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void fetchDashboardData();
    };
    refresh();
    const timer = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [userId, fetchDashboardData]);
}
