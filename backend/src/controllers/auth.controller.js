import bcrypt from 'bcryptjs';
import User, {BCRYPT_SALT_ROUNDS} from '../models/User.model.js';
import { sendEmailAlert } from '../utils/email.service.js';
import logger from '../utils/logger.js';
import generateToken from '../utils/generateToken.js';
import { validatePassword } from '../utils/password.util.js';
import { authCookieOptions,AUTH_COOKIE_MAX_AGE,AUTH_COOKIE_NAME } from '../utils/authCookie.js';
import { createOtpChallenge, hashOtp, isValidOtpFormat, OTP_PURPOSE, OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_MS, OTP_ISSUE_WINDOW_MS, OTP_MAX_ISSUES  } from '../utils/otp.util.js';


// const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();
//LOGIC for both registration and otp generation is updated 
// 1. Register User & Trigger Email 2FA OTP
// export const registerUser = async (req, res) => {
//     try {
//         const { name, email, phone, password, balanceAlertThreshold } = req.body;
//         const passwordErr=validatePassword(password)

//         if (!name || !email || !password) {
//             return res.status(400).json({ success: false, message: 'Please provide name, email, and password.' });
//         }

//         if(passwordErr)
//             return res.status(400).json({success:false,message:passwordErr})

//         const existingUser = await User.findOne({ email });
//         if (existingUser) {
//             return res.status(400).json({ success: false, message: 'User with this email already exists.' });
//         }

//         const otp = generateOTP();
//         const otpExpire = Date.now() + 10 * 60 * 1000; // Valid for 10 minutes

//         const user = await User.create({
//             name,
//             email,
//             phone: phone || '',
//             password,
//             balanceAlertThreshold: balanceAlertThreshold || 500,
//             otpCode: otp,
//             otpExpire,
//             isEmailVerified: false
//         });

//         // Send 2FA verification OTP via Email (Free of cost!)
//         await sendEmailAlert(
//             email, 
//             'Verify Your CoinFlow Account', 
//             `<h3>Welcome to CoinFlow, ${name}</h3><p>Your email verification OTP is: <b>${otp}</b></p><p>This code is valid for 10 minutes.</p>`
//         );

//         logger.info(`User registered, awaiting email 2FA verification: ${email}`);
//         return res.status(201).json({
//             success: true,
//             message: 'Registration successful. Please check your email for the verification OTP.',
//             userId: user._id
//         });
//     } catch (error) {
//         logger.error(`Registration error: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Server error during registration', error: error.message });
//     }
// };

// 1. Register User & Trigger Email Verification OTP

export const registerUser = async (req, res) => {
    try {
        const {name,email,phone,password} = req.body || {};

        // Validate required fields
        if (typeof name !== 'string' ||!name.trim() ||typeof email !== 'string' ||!email.trim() ||typeof password !== 'string' ||!password) 
            return res.status(400).json({success: false,message: 'Please provide name, email, and password.'});

        // Validate password strength
        const passwordErr = validatePassword(password);

        if (passwordErr) 
            return res.status(400).json({success: false,message: passwordErr});

        const normalizedEmail = email.trim().toLowerCase();

        // Check if user already exists
        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: 'User with this email already exists.'
            });
        }

        // Create user document without saving it yet
        const user = new User({
            name: name.trim(),
            email: normalizedEmail,
            phone: phone || '',
            password,
            balanceAlertThreshold: 500,
            isEmailVerified: false
        });

        // Generate secure OTP and its hashed challenge
        const { otp, challenge } = createOtpChallenge({
            userId: user._id,
            purpose: OTP_PURPOSE.EMAIL_VERIFICATION
        });

        // Store only the hashed OTP challenge
        user.emailVerificationOtp = challenge;

        user.emailVerificationOtpLimits={
            windowStartedAt:challenge.issuedAt,
            issuedCount:1,
            lastIssuedAt:challenge.issuedAt
        };

        // Save user and OTP challenge together
        // Password is hashed by the existing pre-save hook
        await user.save();

        // Send original OTP through email
        await sendEmailAlert(
            user.email,
            'Verify Your CoinFlow Account',
            `<h3>Welcome to CoinFlow</h3>
             <p>Your email verification OTP is: <b>${otp}</b></p>
             <p>This code is valid for 10 minutes.</p>`
        );

        logger.info(`User registered, awaiting email verification: ${user._id}`);

        return res.status(201).json({success: true,message: 'Registration successful. Please check your email for the verification OTP.',userId: user._id});

    } catch (error) {

        // Handle duplicate email insertion
        if (error.code === 11000) 
            return res.status(400).json({success: false,message: 'User with this email already exists.'});

        logger.error(`Registration error: ${error.name}`);

        return res.status(500).json({success: false,message: 'Server error during registration'});
    }
};


//VERFY OTP also changed
// 2. Verify Email 2FA OTP
// export const verifyEmailOTP = async (req, res) => {
//     try {
//         const { userId, otp } = req.body;

//         const user = await User.findById(userId);
//         if (!user) {
//             return res.status(404).json({ success: false, message: 'User not found.' });
//         }

//         if (user.isEmailVerified) {
//             return res.status(400).json({ success: false, message: 'Email is already verified.' });
//         }

//         if (user.otpCode !== otp || user.otpExpire < Date.now()) {
//             return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
//         }

//         user.isEmailVerified = true;
//         user.otpCode = undefined;
//         user.otpExpire = undefined;
//         await user.save();

//         logger.info(`Email successfully verified for user: ${user.email}`);
//         return res.status(200).json({ success: true, message: 'Email verified successfully! You can now log in.' });
//     } catch (error) {
//         logger.error(`OTP verification error: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Server error during verification' });
//     }
// };

// 2. Verify Email OTP

export const verifyEmailOTP = async (req, res) => {
    try {
        const { userId, otp } = req.body || {};

        // Validate incoming request
        if (typeof userId !== 'string' ||!/^[a-fA-F0-9]{24}$/.test(userId) ||!isValidOtpFormat(otp)) 
            return res.status(400).json({success: false,message: 'Invalid verification request.'});
        

        // Retrieve user and explicitly select hidden OTP challenge
        const user = await User.findById(userId).select('isEmailVerified +emailVerificationOtp');

        if (!user) 
            return res.status(400).json({success: false,message: 'Invalid verification request.'});
        

        if (user.isEmailVerified) 
            return res.status(400).json({success: false,message: 'Email is already verified.'});

        const challenge = user.emailVerificationOtp;

        // Check whether OTP exists and is still valid
        if (!challenge ||challenge.expiresAt.getTime() <= Date.now()) 
            return res.status(400).json({success: false,message: 'OTP has expired. Please request a new OTP.'});
        

        // Check persistent failed attempt counter
        if (challenge.attempts >= OTP_MAX_ATTEMPTS) 
            return res.status(429).json({success: false,message: 'Maximum OTP attempts exceeded. Please request a new OTP.'});

        // Hash the OTP submitted by the user
        const submittedHash = hashOtp({
            otp,
            userId: user._id,
            purpose: OTP_PURPOSE.EMAIL_VERIFICATION,
            challengeId: challenge.challengeId
        });

        // Common conditions for atomic database updates
        const activeChallengeFilter = {
            _id: user._id,

            isEmailVerified: false,

            'emailVerificationOtp.challengeId':
                challenge.challengeId,

            'emailVerificationOtp.expiresAt': {
                $gt: new Date()
            },

            'emailVerificationOtp.attempts': {
                $lt: OTP_MAX_ATTEMPTS
            }
        };

        // Attempt to verify the correct OTP atomically
        const verifiedUser = await User.findOneAndUpdate(
            {
                ...activeChallengeFilter,

                'emailVerificationOtp.hash': submittedHash
            },
            {
                $set: {
                    isEmailVerified: true
                },

                $unset: {
                    emailVerificationOtp: '',
                    emailVerificationOtpLimits: '',
                    // otpCode: '',
                    // otpExpire: ''
                }
            },
            {
                new: true
            }
        ).select('_id isEmailVerified');

        // OTP verification successful
        if (verifiedUser) {

            logger.info(`Email successfully verified for user: ${verifiedUser._id}`);

            return res.status(200).json({success: true,message: 'Email verified successfully! You can now log in.'});
        }

        // Incorrect OTP: increment failed attempts atomically
        const failedAttempt = await User.findOneAndUpdate(
            {
                ...activeChallengeFilter,

                'emailVerificationOtp.expiresAt': {
                    $gt: new Date()
                },

                'emailVerificationOtp.hash': {
                    $ne: submittedHash
                }
            },
            {
                $inc: {
                    'emailVerificationOtp.attempts': 1
                }
            },
            {
                new: true
            }
        ).select('+emailVerificationOtp');

        // OTP may have expired or been consumed concurrently
        if (!failedAttempt) 
            return res.status(400).json({success: false,message: 'OTP is no longer valid. Please try again.'});
        

        const remainingAttempts = OTP_MAX_ATTEMPTS - failedAttempt.emailVerificationOtp.attempts;

        // All attempts exhausted
        if (remainingAttempts <= 0) 
            return res.status(429).json({success: false,message: 'Maximum OTP attempts exceeded. Please request a new OTP.',remainingAttempts: 0});
        

        // Incorrect OTP with remaining attempts
        return res.status(400).json({success: false,message: `Invalid OTP. ${remainingAttempts} attempts remaining.`,remainingAttempts});

    } catch (error) {

        logger.error(`OTP verification error: ${error.name}`);

        return res.status(500).json({success: false,message: 'Server error during verification'});
    }
};

export const resendEmailOTP = async (req, res) => {
    try {
        const { userId } = req.body || {};

        // Validate MongoDB ObjectId

        if (typeof userId !== 'string' || !/^[a-fA-F0-9]{24}$/.test(userId)) 
            return res.status(400).json({success: false,message: 'Invalid verification request.'});

        // Retrieve current verification information

        const user = await User.findById(userId)
            .select(
                'email isEmailVerified emailVerificationOtpLimits +emailVerificationOtp'
            );

        if (!user || user.isEmailVerified) 
            return res.status(400).json({success: false,message: 'Invalid verification request.'});

        const now = Date.now();

        const limits = user.emailVerificationOtpLimits;

        // Support accounts registered before this change

        const lastIssuedAt =limits?.lastIssuedAt?.getTime() ?? user.emailVerificationOtp?.issuedAt?.getTime() ?? 0;

        // Check resend cooldown

        const cooldownRemaining =OTP_RESEND_COOLDOWN_MS -(now - lastIssuedAt);

        if (cooldownRemaining > 0) {
            const retryAfter = Math.ceil(cooldownRemaining / 1000);
            res.set('Retry-After', String(retryAfter));
            return res.status(429).json({success: false,code: 'OTP_COOLDOWN',message: `Please wait ${retryAfter} seconds before requesting another OTP.`,retryAfter});
        }

        // Determine current issuance window

        let windowStartedAt =
            limits?.windowStartedAt?.getTime() ??
            lastIssuedAt;

        let issuedCount =
            limits?.windowStartedAt
                ? (limits.issuedCount ?? 0)
                : (lastIssuedAt ? 1 : 0);

        // Reset counter when the previous window expires

        if (!windowStartedAt ||now - windowStartedAt >= OTP_ISSUE_WINDOW_MS) {
            windowStartedAt = now;
            issuedCount = 0;
        }

        // Check account-level issuance limit

        if (issuedCount >= OTP_MAX_ISSUES) {
            const retryAfter = Math.ceil((windowStartedAt + OTP_ISSUE_WINDOW_MS - now) / 1000);
            res.set('Retry-After', String(retryAfter));
            return res.status(429).json({success: false,code: 'OTP_ISSUE_LIMIT',message: 'Maximum OTP requests exceeded. Please try again later.',retryAfter});
        }

        // Generate a new secure OTP challenge

        const { otp, challenge } = createOtpChallenge({
            userId: user._id,
            purpose: OTP_PURPOSE.EMAIL_VERIFICATION
        });

        // Ensure the challenge has not changed since reading it

        const challengeFilter =
            user.emailVerificationOtp?.challengeId
                ? {
                    'emailVerificationOtp.challengeId':
                        user.emailVerificationOtp.challengeId
                }
                : {
                    'emailVerificationOtp.challengeId': {
                        $exists: false
                    }
                };

        // Atomically replace the OTP and update limits

        const updatedUser = await User.findOneAndUpdate(

            {
                _id: user._id,

                isEmailVerified: false,

                ...challengeFilter,

                $or: [
                    {
                        'emailVerificationOtpLimits.lastIssuedAt': {
                            $exists: false
                        }
                    },
                    {
                        'emailVerificationOtpLimits.lastIssuedAt': {
                            $lte: new Date(
                                now - OTP_RESEND_COOLDOWN_MS
                            )
                        }
                    }
                ]
            },

            {
                $set: {

                    emailVerificationOtp: challenge,

                    emailVerificationOtpLimits: {

                        windowStartedAt:
                            new Date(windowStartedAt),

                        issuedCount: issuedCount + 1,

                        lastIssuedAt: challenge.issuedAt

                    }
                }
            },

            {
                new: true
            }

        ).select('_id email');

        // Another request may have already issued an OTP

        if (!updatedUser)
            return res.status(409).json({success: false,message: 'Verification state has changed. Please try again.'    });

        // Send OTP only to the registered email address

        await sendEmailAlert(

            updatedUser.email,

            'Verify Your CoinFlow Account',

            `<h3>CoinFlow Email Verification</h3>
             <p>Your new verification OTP is:
             <b>${otp}</b></p>
             <p>This code is valid for 10 minutes.</p>
             <p>Any previously issued verification code
             is no longer valid.</p>`

        );

        logger.info(`Verification OTP resent for user: ${updatedUser._id}`);
        return res.status(200).json({success: true,message: 'A new verification OTP has been sent to your email.',retryAfter: OTP_RESEND_COOLDOWN_MS / 1000});
    } catch (error) {
        logger.error(`Resend OTP error: ${error.name}`);
        return res.status(500).json({success: false,message: 'Unable to resend verification OTP. Please try again later.'});
    }
};

// 3. Request Password Reset OTP (Forgot Password)
// export const forgotPassword = async (req, res) => {
//     try {
//         const { email } = req.body;
//         if (!email) {
//             return res.status(400).json({ success: false, message: 'Please provide your registered email address.' });
//         }

//         const user = await User.findOne({ email });
//         if (!user) {
//             return res.status(404).json({ success: false, message: 'No account associated with this email.' });
//         }

//         const otp = generateOTP();
//         user.otpCode = otp;
//         user.otpExpire = Date.now() + 10 * 60 * 1000;
//         await user.save();

//         await sendEmailAlert(
//             email,
//             'CoinFlow Password Reset Request',
//             `<p>You requested a password reset for your CoinFlow account.</p><p>Your reset OTP is: <b>${otp}</b></p><p>Valid for 10 minutes.</p>`
//         );

//         return res.status(200).json({ success: true, message: 'Password reset OTP sent to your email.' });
//     } catch (error) {
//         logger.error(`Forgot password error: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Server error processing request' });
//     }
// };


export const forgotPassword = async (req, res) => {

    // Same public response regardless of account existence

    const genericResponse = {
        success: true,
        message: 'If an eligible account exists with this email, a password reset OTP will be sent.'
    };

    try {
        const { email } = req.body || {};

        // Validate email format
        if (typeof email !== 'string' || !email.trim() || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) 
            return res.status(400).json({success: false,message: 'Please provide a valid email address.'});

        const normalizedEmail = email.trim().toLowerCase();

        // Retrieve password recovery information
        const user = await User.findOne({email: normalizedEmail,isEmailVerified: true}).select(
            'email isEmailVerified passwordResetOtpLimits +passwordResetOtp'
        );


        // Do not disclose whether the account exists

        if (!user) 
            return res.status(200).json(genericResponse);

        const now = Date.now();
        const limits = user.passwordResetOtpLimits;

        // Check persistent cooldown
        const lastIssuedAt = limits?.lastIssuedAt?.getTime() ?? user.passwordResetOtp?.issuedAt?.getTime() ?? 0;

        const cooldownRemaining = OTP_RESEND_COOLDOWN_MS - (now - lastIssuedAt);


        if (cooldownRemaining > 0) 
            return res.status(200).json(genericResponse);

        // Determine current issuance window
        let windowStartedAt = limits?.windowStartedAt?.getTime() ?? lastIssuedAt;

        let issuedCount =limits?.windowStartedAt ? (limits.issuedCount ?? 0) : (lastIssuedAt ? 1 : 0);

        // Reset expired issuance window
        if (!windowStartedAt || now - windowStartedAt >= OTP_ISSUE_WINDOW_MS) {
            windowStartedAt = now;
            issuedCount = 0;
        }

        // Enforce account-level issuance limit
        if (issuedCount >= OTP_MAX_ISSUES) 
            return res.status(200).json(genericResponse);

        // Generate secure password reset OTP
        const { otp, challenge } = createOtpChallenge({userId: user._id,purpose: OTP_PURPOSE.PASSWORD_RESET});

        // Ensure the existing challenge has not changed
        const challengeFilter =
            user.passwordResetOtp?.challengeId
                ? {
                    'passwordResetOtp.challengeId':
                        user.passwordResetOtp.challengeId
                }
                : {
                    'passwordResetOtp.challengeId': {
                        $exists: false
                    }
                };


        // Atomically replace challenge and issuance limits

        const updatedUser = await User.findOneAndUpdate(

            {
                _id: user._id,

                isEmailVerified: true,

                ...challengeFilter,

                $or: [
                    {
                        'passwordResetOtpLimits.lastIssuedAt': {
                            $exists: false
                        }
                    },
                    {
                        'passwordResetOtpLimits.lastIssuedAt': {
                            $lte: new Date(
                                now - OTP_RESEND_COOLDOWN_MS
                            )
                        }
                    }
                ]
            },

            {
                $set: {

                    passwordResetOtp: challenge,

                    passwordResetOtpLimits: {

                        windowStartedAt:
                            new Date(windowStartedAt),

                        issuedCount: issuedCount + 1,

                        lastIssuedAt: challenge.issuedAt

                    }
                }
            },

            {
                new: true
            }

        ).select('_id email');


        // Another request may have already issued an OTP

        if (!updatedUser) 
            return res.status(200).json(genericResponse);

        // Send OTP only to the registered email

        await sendEmailAlert(
            updatedUser.email,

            'CoinFlow Password Reset Request',

            `<h3>CoinFlow Password Recovery</h3>

             <p>You requested a password reset for
             your CoinFlow account.</p>

             <p>Your password reset OTP is:
             <b>${otp}</b></p>

             <p>This code is valid for 10 minutes.</p>

             <p>If you did not request a password reset,
             you can ignore this email.</p>`

        );
        logger.info(`Password reset OTP issued for user: ${updatedUser._id}`);
        return res.status(200).json(genericResponse);
    } catch (error) {
logger.error(`Forgot password error: ${error.name}`);
        return res.status(200).json(genericResponse);
    }
};


// 4. Reset Password with OTP
// export const resetPassword = async (req, res) => {
//     try {
//         const { email, otp, newPassword } = req.body;

//         if (!email || !otp || !newPassword) {
//             return res.status(400).json({ success: false, message: 'Please provide email, otp, and newPassword.' });
//         }

//         const user = await User.findOne({ email });
//         if (!user || user.otpCode !== otp || user.otpExpire < Date.now()) {
//             return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
//         }

//         user.password = newPassword; // Automatically hashed by pre-save hook!
//         user.otpCode = undefined;
//         user.otpExpire = undefined;
//         await user.save();

//         logger.info(`Password successfully reset for user: ${email}`);
//         return res.status(200).json({ success: true, message: 'Password reset successfully. Please log in.' });
//     } catch (error) {
//         logger.error(`Reset password error: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Server error resetting password' });
//     }
// };


export const resetPassword = async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body || {};

        // Validate required fields
        if (typeof email !== 'string' || !email.trim() || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !isValidOtpFormat(otp) || typeof newPassword !== 'string' || !newPassword) 
            return res.status(400).json({success: false,message: 'Please provide a valid email, OTP and new password.'});

        // Validate new password strength
        const passwordErr = validatePassword(newPassword);

        if (passwordErr) 
            return res.status(400).json({success: false,message: passwordErr});

        const normalizedEmail = email.trim().toLowerCase();

        // Retrieve password reset challenge
        const user = await User.findOne({
            email: normalizedEmail,
            isEmailVerified: true
        }).select(
            'isEmailVerified +passwordResetOtp'
        );

        const invalidOtpResponse = {success: false,message: 'Invalid or expired OTP. Please request a new OTP.'};

        if (!user) 
            return res.status(400).json(invalidOtpResponse);

        const challenge = user.passwordResetOtp;

        // Validate OTP expiry
        if (
            !challenge ||
            challenge.expiresAt.getTime() <= Date.now()
        ) {
            return res.status(400).json(invalidOtpResponse);
        }

        // Check persistent attempt counter
        if (challenge.attempts >= OTP_MAX_ATTEMPTS) 
            return res.status(400).json(invalidOtpResponse);

        // Hash the submitted OTP
        const submittedHash = hashOtp({

            otp,

            userId: user._id,

            purpose: OTP_PURPOSE.PASSWORD_RESET,

            challengeId: challenge.challengeId

        });


        // Conditions shared by atomic database updates
        const activeChallengeFilter = {
            _id: user._id,

            isEmailVerified: true,

            'passwordResetOtp.challengeId':
                challenge.challengeId,

            'passwordResetOtp.expiresAt': {
                $gt: new Date()
            },

            'passwordResetOtp.attempts': {
                $lt: OTP_MAX_ATTEMPTS
            }
        };


        // Handle incorrect OTP

        if (submittedHash !== challenge.hash) {
            await User.findOneAndUpdate(
                {
                    ...activeChallengeFilter,
                    'passwordResetOtp.hash': {
                        $ne: submittedHash
                    }
                },
                {
                    $inc: {
                        'passwordResetOtp.attempts': 1
                    }
                }
            );

            return res.status(400).json(invalidOtpResponse);
        }

        // Explicitly hash the new password
        // findOneAndUpdate does NOT execute pre-save middleware
        const hashedPassword = await bcrypt.hash(newPassword,BCRYPT_SALT_ROUNDS);

        // Atomically update password and consume OTP
        const updatedUser = await User.findOneAndUpdate(

            {
                ...activeChallengeFilter,

                'passwordResetOtp.hash': submittedHash,

                // Recheck expiry after bcrypt hashing

                'passwordResetOtp.expiresAt': {
                    $gt: new Date()
                }
            },

            {
                $set: {
                    password: hashedPassword
                },

                $unset: {
                    passwordResetOtp: ''
                },

                $inc: {
                    sessionVersion: 1
                }
            },

            {
                new: true,
                runValidators: true
            }

        ).select('_id');

        // OTP expired, replaced, locked or already consumed

        if (!updatedUser) 
            return res.status(400).json(invalidOtpResponse);


        // Clear the current browser's authentication cookie

        res.clearCookie(AUTH_COOKIE_NAME,authCookieOptions);

        res.set('Cache-Control', 'no-store');

        logger.info(`Password successfully reset for user: ${updatedUser._id}`);
        return res.status(200).json({success: true,message: 'Password reset successfully. Please log in.'});
    } catch (error) {
        logger.error(`Reset password error: ${error.name}`);
        return res.status(500).json({success: false,message: 'Unable to reset password. Please try again later.'});
  }
};

//User login controller
export const userLogin=async(req,res)=>{
    try{
        const {email,password}=req.body

        if(typeof email!=='string'||typeof password!=='string'||!email.trim()||!password)
            return res.status(400).json({success:false,message:'Both feilds are required'})
        
        const user=await User.findOne({email:email.trim().toLowerCase()}).select('+password')
        if(!user)
            return res.status(401).json({success:false,message:'Invalid email or password'})
        
        const isMatch=await bcrypt.compare(password,user.password)
        if(!isMatch)
            return res.status(401).json({success:false,message:'Invalid email or password'})
        
        // if(!user.isEmailVerified)
        //     return res.status(403).json({message:'Email not verified,please verify your email using the OTP sent to your mail',userId:user._id})
        if(!user.isEmailVerified)
            return res.status(403).json({success:false,message:"Please verify your email",code:'EMAIL_NOT_VERIFIED',userId:user._id,email:user.email})

        const token=generateToken(user._id, user.sessionVersion ?? 0)

        res.cookie(AUTH_COOKIE_NAME,token,{...authCookieOptions,maxAge:AUTH_COOKIE_MAX_AGE})

        res.set('Cache-Control','no-store')        
        logger.info(`User logged in: ${user.email}`)
        
        res.status(200).json({
            status:'SUCCESS',
            user:{
                id:user._id,
                name:user.name,
                email:user.email,
                phone:user.phone||'',
                isEmailVerified:user.isEmailVerified,
                balanceAlertThreshold:user.balanceAlertThreshold??500,
                themePreference:user.themePreference,
                createdAt:user.createdAt
            }})
            
        } catch(error){            
            logger.error(`Error while logging in: ${error.message}`)
            return res.status(500).json({success:false,message:'Some server error during login',error:error.message})
    }
}

export const userLogout=(req,res)=>{
    res.clearCookie(AUTH_COOKIE_NAME,authCookieOptions)
    res.set('Cache-Control','no-store')
    return res.status(200).json({success:true,message:'Logged out successfully'})
}