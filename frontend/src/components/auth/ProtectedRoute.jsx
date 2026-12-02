import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "../../store/useAuthStore.js";

const ProtectedRoute = () => {
    const status = useAuthStore((state) => state.status);
    const error = useAuthStore((state) => state.error);
    const initializeAuth = useAuthStore(
        (state) => state.initializeAuth
    );

    if (status === "checking") {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <p>Verifying your session...</p>
            </div>
        );
    }

    if (status === "error") {
        return (
            <div className="flex min-h-screen flex-col items-center justify-center gap-4">
                <p>{error}</p>

                <button
                    onClick={initializeAuth}
                    className="cf-btn-primary px-5 py-2"
                >
                    Retry
                </button>
            </div>
        );
    }

    if (status !== "authenticated") {
        return <Navigate to="/login" replace />;
    }

    return <Outlet />;
};

export default ProtectedRoute;