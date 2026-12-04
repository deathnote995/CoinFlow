
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthSplitLayout from "../auth/AuthSplitLayout";
import {
  forgotPassword,
  resetPassword
} from "../../services/authApi";
import { useAuthStore } from "../../store/useAuthStore";

const RESEND_TIMEOUT_SECONDS = 60;

const ForgotPasswordPage = () => {

  const navigate = useNavigate();

  const clearSession = useAuthStore(
    (state) => state.clearSession
  );

  const [step, setStep] = useState("email");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");


  // Password validation rules

  const passwordRules = [
    {
      label: "At least 8 characters",
      valid: newPassword.length >= 8
    },
    {
      label: "At least one uppercase letter",
      valid: /[A-Z]/.test(newPassword)
    },
    {
      label: "At least one lowercase letter",
      valid: /[a-z]/.test(newPassword)
    },
    {
      label: "At least one number",
      valid: /[0-9]/.test(newPassword)
    },
    {
      label: "At least one special character",
      valid: /[^A-Za-z0-9\s]/.test(newPassword)
    },
    {
      label: "Maximum 72 bytes",
      valid: new TextEncoder().encode(newPassword).length <= 72
    }
  ];

  const isPasswordValid = passwordRules.every(
    (rule) => rule.valid
  );


  // Resend countdown

  useEffect(() => {

    if (!resendAvailableAt) return;

    const updateCountdown = () => {

      const remaining = Math.max(
        0,
        Math.ceil((resendAvailableAt - Date.now()) / 1000)
      );

      setSecondsLeft(remaining);
    };

    updateCountdown();

    const timer = setInterval(updateCountdown, 1000);

    return () => clearInterval(timer);

  }, [resendAvailableAt]);


  const startCooldown = () => {

    setSecondsLeft(RESEND_TIMEOUT_SECONDS);

    setResendAvailableAt(
      Date.now() + RESEND_TIMEOUT_SECONDS * 1000
    );

  };


  // Step 1: Request password reset OTP

  const handleSendOtp = async (e) => {

    e.preventDefault();

    if (loading) return;

    setErrorMsg("");
    setInfoMsg("");

    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      setErrorMsg("Please enter your registered email.");
      return;
    }

    setLoading(true);

    try {

      const response = await forgotPassword({
        email: normalizedEmail
      });

      setEmail(normalizedEmail);
      setOtp("");

      setInfoMsg(response.message);

      startCooldown();

      setStep("reset");

    } catch (err) {

      setErrorMsg(err.message);

    } finally {

      setLoading(false);

    }
  };


  // Request another password reset OTP

  const handleResendOtp = async () => {

    if (
      loading ||
      resendAvailableAt > Date.now()
    ) return;

    setLoading(true);
    setErrorMsg("");
    setInfoMsg("");

    try {

      const response = await forgotPassword({
        email
      });

      setInfoMsg(response.message);

      startCooldown();

    } catch (err) {

      setErrorMsg(err.message);

      if (
        err.status === 429 &&
        Number.isFinite(err.data?.retryAfter) &&
        err.data.retryAfter > 0
      ) {

        setSecondsLeft(err.data.retryAfter);

        setResendAvailableAt(
          Date.now() + err.data.retryAfter * 1000
        );

      }

    } finally {

      setLoading(false);

    }
  };


  // Step 2: Validate OTP and update password

  const handleResetPassword = async (e) => {

    e.preventDefault();

    if (loading) return;

    setErrorMsg("");
    setInfoMsg("");

    if (!/^\d{6}$/.test(otp)) {

      setErrorMsg("Please enter a valid 6-digit OTP.");
      return;

    }

    if (!isPasswordValid) {

      setErrorMsg(
        "Please satisfy all password requirements."
      );
      return;

    }

    if (newPassword !== confirmPassword) {

      setErrorMsg("Passwords do not match.");
      return;

    }

    setLoading(true);

    try {

      await resetPassword({
        email,
        otp,
        newPassword
      });

      // Clear sensitive form values

      setOtp("");
      setNewPassword("");
      setConfirmPassword("");

      // Backend clears the authentication cookie.
      // Clear the frontend authentication state as well.

      clearSession();

      navigate("/login", {
        replace: true,
        state: {
          passwordReset: true
        }
      });

    } catch (err) {

      setErrorMsg(err.message);

    } finally {

      setLoading(false);

    }
  };


  const handleChangeEmail = () => {

    if (loading) return;

    setStep("email");

    setOtp("");
    setNewPassword("");
    setConfirmPassword("");

    setErrorMsg("");
    setInfoMsg("");

    setSecondsLeft(0);
    setResendAvailableAt(0);

  };


  const formattedTime =
    `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:` +
    `${String(secondsLeft % 60).padStart(2, "0")}`;


  const inputStyle = {
    backgroundColor: "var(--bg-app)",
    borderColor: "var(--border-color)",
    color: "var(--text-main)"
  };

  const inputClass =
    "w-full rounded-lg border px-3.5 py-2.5 text-sm " +
    "outline-none focus:ring-2 focus:ring-orange-500 " +
    "disabled:opacity-60";


  return (

    <AuthSplitLayout>

      <div>

        <h2 className="text-2xl font-bold tracking-tight">
          Reset Password
        </h2>

        <p
          style={{ color: "var(--text-muted)" }}
          className="mt-1 text-sm"
        >
          {step === "email"
            ? "Enter your registered email to receive a recovery OTP."
            : "Enter your recovery OTP and create a new password."
          }
        </p>


        {/* Error message */}

        {errorMsg && (

          <p
            role="alert"
            className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
          >
            {errorMsg}
          </p>

        )}


        {/* Information message */}

        {infoMsg && (

          <p
            role="status"
            style={{ color: "var(--accent)" }}
            className="mt-3 text-xs font-medium"
          >
            {infoMsg}
          </p>

        )}


        {/* Step 1: Enter email */}

        {step === "email" && (

          <form
            onSubmit={handleSendOtp}
            className="mt-6 space-y-4"
          >

            <div>

              <label
                htmlFor="fp-email"
                className="mb-1.5 block text-sm font-medium"
              >
                Registered Email
              </label>

              <input
                id="fp-email"
                type="email"
                autoComplete="email"
                required
                disabled={loading}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                style={inputStyle}
                className={inputClass}
              />

            </div>

            <button
              type="submit"
              disabled={loading}
              className="cf-btn-primary w-full cursor-pointer py-2.5 text-sm disabled:opacity-60"
            >
              {loading ? "Requesting OTP..." : "Send OTP"}
            </button>

          </form>

        )}


        {/* Step 2: Enter OTP and new password */}

        {step === "reset" && (

          <form
            onSubmit={handleResetPassword}
            className="mt-6 space-y-4"
          >

            <p
              style={{ color: "var(--text-muted)" }}
              className="text-xs"
            >
              Recovery email: <strong>{email}</strong>
            </p>


            {/* OTP input */}

            <div>

              <label
                htmlFor="fp-otp"
                className="mb-1.5 block text-sm font-medium"
              >
                Enter 6-Digit OTP
              </label>

              <input
                id="fp-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                disabled={loading}
                value={otp}
                onChange={(e) =>
                  setOtp(e.target.value.replace(/\D/g, ""))
                }
                placeholder="123456"
                style={inputStyle}
                className={`${inputClass} tracking-widest`}
              />

            </div>


            {/* New password */}

            <div>

              <label
                htmlFor="fp-new-pass"
                className="mb-1.5 block text-sm font-medium"
              >
                New Password
              </label>

              <input
                id="fp-new-pass"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                disabled={loading}
                value={newPassword}
                onChange={(e) =>
                  setNewPassword(e.target.value)
                }
                placeholder="Enter new password"
                style={inputStyle}
                className={inputClass}
              />


              {/* Password strength requirements */}

              {newPassword && (

                <div className="mt-2 space-y-1">

                  {passwordRules.map((rule) => (

                    <p
                      key={rule.label}
                      className={`text-xs ${
                        rule.valid
                          ? "text-green-500"
                          : "text-red-500"
                      }`}
                    >
                      {rule.valid ? "✓" : "○"} {rule.label}
                    </p>

                  ))}

                </div>

              )}

            </div>


            {/* Confirm password */}

            <div>

              <label
                htmlFor="fp-confirm-pass"
                className="mb-1.5 block text-sm font-medium"
              >
                Confirm New Password
              </label>

              <input
                id="fp-confirm-pass"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                disabled={loading}
                value={confirmPassword}
                onChange={(e) =>
                  setConfirmPassword(e.target.value)
                }
                placeholder="Re-enter new password"
                style={inputStyle}
                className={inputClass}
              />

              {confirmPassword &&
                newPassword !== confirmPassword && (

                  <p className="mt-1 text-xs text-red-500">
                    Passwords do not match.
                  </p>

              )}

            </div>


            {/* Show password */}

            <label
              style={{ color: "var(--text-muted)" }}
              className="flex items-center gap-2 text-xs"
            >

              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) =>
                  setShowPassword(e.target.checked)
                }
                className="accent-orange-500"
              />

              Show passwords

            </label>


            {/* Submit password reset */}

            <button
              type="submit"
              disabled={
                loading ||
                !isPasswordValid ||
                otp.length !== 6 ||
                newPassword !== confirmPassword
              }
              className="cf-btn-primary w-full cursor-pointer py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading
                ? "Processing..."
                : "Update Password"
              }
            </button>


            {/* Resend OTP */}

            <div
              style={{ color: "var(--text-muted)" }}
              className="flex flex-col items-center gap-1 pt-2 text-center text-xs"
            >

              <button
                type="button"
                onClick={handleResendOtp}
                disabled={loading || secondsLeft > 0}
                style={{
                  color: loading || secondsLeft > 0
                    ? "var(--text-muted)"
                    : "var(--accent)"
                }}
                className={`font-semibold ${
                  loading || secondsLeft > 0
                    ? "cursor-not-allowed opacity-60"
                    : "cursor-pointer hover:underline"
                }`}
              >
                Resend OTP
              </button>

              {secondsLeft > 0 && (

                <span>
                  Resend available in {formattedTime}
                </span>

              )}

              <button
                type="button"
                disabled={loading}
                onClick={handleChangeEmail}
                style={{ color: "var(--accent)" }}
                className="mt-2 font-semibold hover:underline"
              >
                Change email
              </button>

            </div>

          </form>

        )}


        <p
          style={{ color: "var(--text-muted)" }}
          className="mt-6 text-center text-sm"
        >

          Remembered your password?{" "}

          <Link
            to="/login"
            style={{ color: "var(--accent)" }}
            className="font-semibold hover:underline"
          >
            Back to Login
          </Link>

        </p>

      </div>

    </AuthSplitLayout>

  );
};

export default ForgotPasswordPage;
