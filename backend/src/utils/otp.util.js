import crypto from 'node:crypto'

export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

export const OTP_ISSUE_WINDOW_MS = 60 * 60 * 1000;

export const OTP_MAX_ISSUES = 5;

export const OTP_EXPIRY_MS = 10 * 60 * 1000

export const OTP_MAX_ATTEMPTS = 5

export const OTP_PURPOSE = Object.freeze({
    EMAIL_VERIFICATION: 'email_verification',
    PASSWORD_RESET: 'password_reset'
})


export const validateOtpConfig = () => {

    const secret = process.env.OTP_SECRET

    if (
        !secret ||
        !/^[a-fA-F0-9]{64}$/.test(secret)
    ) {
        throw new Error(
            'OTP_SECRET must be a valid 32-byte hex secret'
        )
    }
}


export const generateOtp = () => {

    return crypto
        .randomInt(100000, 1000000)
        .toString()
}


export const isValidOtpFormat = (otp) => {

    return (
        typeof otp === 'string' &&
        /^[0-9]{6}$/.test(otp)
    )
}


export const hashOtp = ({
    otp,
    userId,
    purpose,
    challengeId
}) => {

    validateOtpConfig()

    if (!Object.values(OTP_PURPOSE).includes(purpose)) {
        throw new Error('Invalid OTP purpose')
    }

    const secret = Buffer.from(
        process.env.OTP_SECRET,
        'hex'
    )

    const payload = JSON.stringify([
        userId.toString(),
        purpose,
        challengeId,
        otp
    ])

    return crypto
        .createHmac('sha256', secret)
        .update(payload)
        .digest('hex')
}


export const createOtpChallenge = ({
    userId,
    purpose
}) => {

    const otp = generateOtp()

    const challengeId = crypto.randomUUID()

    const otpHash = hashOtp({
        otp,
        userId,
        purpose,
        challengeId
    })

    const now = Date.now()

    return {
        otp,

        challenge: {
            challengeId,
            hash: otpHash,
            expiresAt: new Date(now + OTP_EXPIRY_MS),
            attempts: 0,
            issuedAt: new Date(now)
        }
    }
}