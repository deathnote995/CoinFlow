import { rateLimit } from 'express-rate-limit'
import logger from '../utils/logger.js'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

// Common rate limiter factory
const createLimiter = ({
    windowMs,
    limit,
    message,
    skipSuccessfulRequests = false
}) => {

    return rateLimit({

        windowMs,

        limit,

        standardHeaders: 'draft-7',

        legacyHeaders: false,

        skipSuccessfulRequests,

        handler: (req, res) => {

            logger.warn('Rate limit exceeded', {
                method: req.method,
                path: req.originalUrl.split('?')[0],
                ip: req.ip
            })

            return res.status(429).json({
                success: false,
                message
            })
        }
    })
}


// General API rate limiter
export const apiLimiter = createLimiter({

    windowMs: MINUTE,

    limit: 300,

    message: 'Too many requests. Please try again later.'
})


// Login rate limiter
export const loginLimiter = createLimiter({

    windowMs: 15 * MINUTE,

    limit: 10,

    skipSuccessfulRequests: true,

    message: 'Too many login attempts. Please try again after 15 minutes.'
})


// Registration rate limiter
export const registerLimiter = createLimiter({

    windowMs: HOUR,

    limit: 5,

    message: 'Too many registration attempts. Please try again later.'
})


// Email verification rate limiter
export const verifyOtpLimiter = createLimiter({

    windowMs: 15 * MINUTE,

    limit: 5,

    message: 'Too many OTP verification attempts. Please try again later.'
})


// Forgot password rate limiter
export const forgotPasswordLimiter = createLimiter({

    windowMs: 15 * MINUTE,

    limit: 3,

    message: 'Too many password recovery requests. Please try again later.'
})


// Reset password rate limiter
export const resetPasswordLimiter = createLimiter({

    windowMs: 15 * MINUTE,

    limit: 5,

    message: 'Too many password reset attempts. Please try again later.'
})


// Resend OTP rate limiter (for future use)
export const resendOtpLimiter = createLimiter({

    windowMs: 15 * MINUTE,

    limit: 3,

    message: 'Too many OTP resend requests. Please try again later.'
})