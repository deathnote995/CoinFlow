import jwt from 'jsonwebtoken'
import logger from '../utils/logger.js'
import User from '../models/User.model.js'
import { AUTH_COOKIE_NAME, authCookieOptions } from '../utils/authCookie.js'

/*export const protect = async (req, res, next) => {
    let token;

    // 1. Check if the Authorization header exists and starts with "Bearer"
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        try {
            // Extract token from "Bearer <token>"
            token = req.headers.authorization.split(' ')[1];

            // 2. Verify signature and expiration using JWT_SECRET
            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            // 3. Fetch user from DB (excluding password) and attach to req.user
            req.user = await User.findById(decoded.id).select('-password');

            if (!req.user) {
                return res.status(401).json({ message: 'Not authorized, user no longer exists' });
            }

            // 4. Pass control to the next middleware or controller
            return next();
        } catch (error) {
            logger.warn(`JWT verification failed: ${error.message}`);
            return res.status(401).json({ message: 'Not authorized, token invalid or expired' });
        }
    }

    if (!token) {
        return res.status(401).json({ message: 'Not authorized, no token provided' });
    }
} */

export const protect = async (req, res, next) => {
    const token = req.cookies?.[AUTH_COOKIE_NAME]

    if (!token)
        return res.status(401).json({ success: false, message: 'Please log in to continue' })

    let decoded

    // Verify the JWT
    try {
        decoded = jwt.verify(
            token,
            process.env.JWT_SECRET,
            { algorithms: ['HS256'] }
        )

    } catch (error) {
        return res.status(401).json({ success: false, message: 'Session invalid or expired. Please log in again' })
    }

    // Verify that the associated user still exists
    try {
        const user = await User.findById(decoded.id).select('-password -otpCode -otpExpire')

        if (!user || !user.isEmailVerified)
            return res.status(401).json({ success: false, message: 'Invalid user session' })

        if (!Number.isInteger(decoded.sessionVersion) || decoded.sessionVersion !== (user.sessionVersion ?? 0)) 
        {
            res.clearCookie(AUTH_COOKIE_NAME,authCookieOptions);
            return res.status(401).json({success: false,message: 'Your session is no longer valid. Please log in again.'});
        }

        req.user = user

        res.set('Cache-Control', 'no-store')

        return next()

    } catch (error) {
        logger.error(`Authentication lookup failed: ${error.name}`)

        return res.status(500).json({ success: false, message: 'Unable to validate session' })
    }
}


//For testing purpose
// export const protect = async (req, res, next) => {
//     logger.info('[AUTH] Middleware entered')

//     const token = req.cookies?.[AUTH_COOKIE_NAME]

//     logger.info(`[AUTH] Cookie present: ${Boolean(token)}`)

//     if (!token) {
//         logger.info('[AUTH] No authentication cookie')

//         return res.status(401).json({
//             success: false,
//             message: 'Please log in to continue'
//         })
//     }

//     let decoded

//     try {
//         logger.info('[AUTH] Verifying JWT')

//         decoded = jwt.verify(
//             token,
//             process.env.JWT_SECRET,
//             { algorithms: ['HS256'] }
//         )

//         logger.info('[AUTH] JWT verification successful')

//     } catch (error) {
//         logger.warn(`[AUTH] JWT verification failed: ${error.name}`)

//         return res.status(401).json({
//             success: false,
//             message: 'Session invalid or expired'
//         })
//     }

//     try {
//         logger.info('[AUTH] Querying MongoDB')

//         const startTime = Date.now()

//         const user = await User.findById(decoded.id)
//             .select('-password -otpCode -otpExpire')
//             .maxTimeMS(5000)

//         logger.info(
//             `[AUTH] MongoDB query completed in ${Date.now() - startTime} ms`
//         )

//         if (!user || !user.isEmailVerified) {
//             return res.status(401).json({
//                 success: false,
//                 message: 'Invalid user session'
//             })
//         }

//         req.user = user

//         res.set('Cache-Control', 'no-store')

//         logger.info('[AUTH] Passing request to controller')

//         return next()

//     } catch (error) {
//         logger.error(`[AUTH] Database error: ${error.name}`)

//         return res.status(500).json({
//             success: false,
//             message: 'Unable to validate session'
//         })
//     }
// }