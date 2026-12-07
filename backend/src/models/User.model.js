import mongoose from "mongoose"
import bcrypt from "bcryptjs"

export const BCRYPT_SALT_ROUNDS = 10;

const otpChallengeSchema = new mongoose.Schema({

    challengeId: {
        type: String,
        required: true
    },

    hash: {
        type: String,
        required: true
    },

    expiresAt: {
        type: Date,
        required: true
    },

    attempts: {
        type: Number,
        default: 0,
        min: 0
    },

    issuedAt: {
        type: Date,
        required: true
    }

}, {
    _id: false
})

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Please add a name'],
        trim: true
    },
    email: {
        type: String,
        required: [true, 'Please add a valid email'],
        lowercase: true,
        unique: true,
        trim: true
    },
    password: {
        type: String,
        required: [true, 'Please add a secure password'],
        minlength: [8, 'Password must be atleast 8 characters long'],
        select: false
        // unique:true,
    },
    phone: { //Optional
        type: String,
        trim: true
    },

    //2FA and Verification status
    isEmailVerified: {
        type: Boolean,
        default: false
    },

    //Temporay otp storage for 2FA and pass resets
    // otpCode:{type:String},
    // otpExpire:{type:Date},

    emailVerificationOtp: {
        type: otpChallengeSchema,
        select: false,
        default: undefined
    },

    emailVerificationOtpLimits: {

        windowStartedAt: {
            type: Date
        },

        issuedCount: {
            type: Number,
            default: 0,
            min: 0
        },

        lastIssuedAt: {
            type: Date
        }

    },

    passwordResetOtp: {
        type: otpChallengeSchema,
        select: false,
        default: undefined
    },

    passwordResetOtpLimits: {

        windowStartedAt: {
            type: Date
        },

        issuedCount: {
            type: Number,
            default: 0,
            min: 0
        },

        lastIssuedAt: {
            type: Date
        }

    },

    sessionVersion: {
        type: Number,
        default: 0,
        min: 0
    },

    balanceAlertThreshold: {
        type: Number,
        default: 500,
        min:[0,'Balance alert threshold cannot be negative']
    },
    themePreference: {
        type: String,
        enum: ['light', 'dark'],
        default: 'light'
    }
}, { timestamps: true })

userSchema.pre('save', async function () {
    if (!this.isModified('password'))
        return
    try {
        // const salt = await bcrypt.genSalt(10)
        this.password = await bcrypt.hash(this.password, BCRYPT_SALT_ROUNDS)
    } catch (error) {
        throw error
    }
})

const User = mongoose.model('User', userSchema)

export default User