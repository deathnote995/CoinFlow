
import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import AuthSplitLayout from "../auth/AuthSplitLayout";
import { verifyEmail, resendOtp } from "../../services/authApi";

const RESEND_TIMEOUT_SECONDS = 60;

const EmailVerificationPage = () => {

  const navigate = useNavigate();
  const location = useLocation();

  const email = location.state?.email;
  const userId = location.state?.userId;

  // Verification states

  const [loading, setLoading] = useState(false);
  const [otp, setOtp] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Resend OTP states

  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [resendCountdown, setResendCountdown] = useState(0);


  // Resend OTP countdown

  useEffect(() => {

    const updateCountdown = () => {

      const remaining = Math.max(
        0,
        Math.ceil((resendAvailableAt - Date.now()) / 1000)
      );

      setResendCountdown(remaining);
    };

    updateCountdown();

    if (resendAvailableAt <= Date.now()) return;

    const timer = setInterval(updateCountdown, 1000);

    return () => clearInterval(timer);

  }, [resendAvailableAt]);


  // Verify OTP

  const handleSubmit = async (e) => {

    e.preventDefault();

    if (loading || resendLoading) return;

    setStatusMsg("");
    setResendMessage("");

    if (!userId) {
      setStatusMsg("Registration details are missing.");
      return;
    }

    if (!/^\d{6}$/.test(otp)) {
      setStatusMsg("Please enter a valid 6-digit OTP.");
      return;
    }

    setLoading(true);

    try {

      await verifyEmail({
        userId,
        otp,
      });

      navigate("/login", {
        replace: true,
        state: { verified: true },
      });

    } catch (err) {

      setStatusMsg(err.message);

    } finally {

      setLoading(false);

    }
  };


  // Resend OTP

  const handleResendOtp = async () => {

    if (
      loading ||
      resendLoading ||
      resendAvailableAt > Date.now()
    ) {
      return;
    }

    if (!userId) {
      setStatusMsg("Registration details are missing.");
      return;
    }

    setResendLoading(true);
    setStatusMsg("");
    setResendMessage("");

    try {

      const response = await resendOtp({
        userId,
      });

      // Clear the previously entered OTP

      setOtp("");

      // Display backend success message

      setResendMessage(response.message);

      // Start cooldown using backend response

      setResendAvailableAt(
        Date.now() +
        (response.retryAfter ?? RESEND_TIMEOUT_SECONDS) * 1000
      );

    } catch (err) {

      setStatusMsg(err.message);

      // Handle backend cooldown or issuance limit

      if (
        err.status === 429 &&
        Number.isFinite(err.data?.retryAfter) &&
        err.data.retryAfter > 0
      ) {

        setResendAvailableAt(
          Date.now() + err.data.retryAfter * 1000
        );

      }

    } finally {

      setResendLoading(false);

    }
  };


  // Format countdown as MM:SS

  const formattedTime =
    `${String(Math.floor(resendCountdown / 60)).padStart(2, "0")}:` +
    `${String(resendCountdown % 60).padStart(2, "0")}`;


  // Disable resend during verification, resend or cooldown

  const isResendDisabled =
    loading ||
    resendLoading ||
    resendCountdown > 0;


  // Prevent direct access without verification details

  if (!userId || !email) {
    return <Navigate to="/register" replace />;
  }


  return (

    <AuthSplitLayout>

      <div>

        <h2 className="text-2xl font-bold tracking-tight">
          Email Verification
        </h2>

        <p
          style={{ color: "var(--text-muted)" }}
          className="mt-1 text-sm"
        >
          An OTP has been sent to{" "}
          <strong style={{ color: "var(--text-main)" }}>
            {email}
          </strong>
        </p>


        <form
          onSubmit={handleSubmit}
          className="mt-6 space-y-4"
        >

          <div>

            <label
              htmlFor="verify-otp"
              className="mb-1.5 block text-sm font-medium"
            >
              Enter 6-Digit OTP
            </label>

            <input
              id="verify-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              disabled={loading || resendLoading}
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value.replace(/\D/g, ""))
              }
              placeholder="123456"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-color)",
                color: "var(--text-main)",
              }}
              className="w-full rounded-lg border px-3.5 py-2.5 text-sm tracking-widest outline-none focus:ring-2 focus:ring-orange-500 disabled:opacity-60"
            />

          </div>


          {/* Error message */}

          {statusMsg && (
            <p
              role="alert"
              className="text-xs font-medium text-red-500"
            >
              {statusMsg}
            </p>
          )}


          {/* Resend success message */}

          {resendMessage && (
            <p
              role="status"
              className="text-xs font-medium text-green-500"
            >
              {resendMessage}
            </p>
          )}


          <button
            disabled={loading || resendLoading}
            type="submit"
            className="cf-btn-primary w-full cursor-pointer py-2.5 text-sm disabled:opacity-60"
          >
            {loading ? "Verifying..." : "Verify"}
          </button>

        </form>


        {/* Resend OTP section */}

        <div
          style={{ color: "var(--text-muted)" }}
          className="mt-6 flex flex-col items-center gap-1.5 text-center text-sm"
        >

          <p>

            Didn&apos;t get the OTP?{" "}

            <button
              type="button"
              onClick={handleResendOtp}
              disabled={isResendDisabled}
              style={{
                color: isResendDisabled
                  ? "var(--text-muted)"
                  : "var(--accent)",
              }}
              className={`font-semibold ${
                isResendDisabled
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer hover:underline"
              }`}
            >

              {resendLoading ? "Sending OTP..." : "Resend OTP"}

            </button>

          </p>


          {resendCountdown > 0 && (

            <span className="text-xs font-medium">

              Resend available in{" "}
              <strong>{formattedTime}</strong>

            </span>

          )}

        </div>

      </div>

    </AuthSplitLayout>

  );
};

export default EmailVerificationPage;
