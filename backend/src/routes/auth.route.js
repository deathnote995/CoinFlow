import { registerUser, verifyEmailOTP,resendEmailOTP, resetPassword, forgotPassword, userLogin, userLogout } from "../controllers/auth.controller.js";
import { loginLimiter, registerLimiter, verifyOtpLimiter, resetPasswordLimiter, forgotPasswordLimiter, resendOtpLimiter } from "../middlewares/rateLimit.middleware.js";
import { Router } from "express";

const router=Router()

router.post('/register',registerLimiter,registerUser)
router.post('/verify-otp',verifyOtpLimiter,verifyEmailOTP)
router.post('/resend-otp',resendOtpLimiter,resendEmailOTP)
router.post('/forgot-password',forgotPasswordLimiter, forgotPassword);
router.post('/reset-password', resetPasswordLimiter,resetPassword);
router.post('/login',loginLimiter,userLogin)
router.post('/logout',userLogout)

export default router;