import './config/env.js'
import companionRoutes,{mobileRouter} from './routes/companion.route.js'
import CompanionDevice from './models/CompanionDevice.model.js'
import CompanionAccount from './models/CompanionAccount.model.js'
import SmsReceipt from './models/SmsReceipt.model.js'
import TransactionClassificationRule from "./models/TransactionClassificationRule.model.js";
// import dotenv from 'dotenv'
// dotenv.config()
import cors from 'cors'
import express, { json } from 'express'
import {createServer as createHttpsServer} from 'node:https'
import {readFileSync} from 'node:fs'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import logger from './utils/logger.js'
import connectDB from './config/db.js'
import AccountSourceIdentity from './models/AccountSourceIdentity.model.js'
import StatementImport from './models/StatementImport.model.js'
import Transaction from './models/Transaction.model.js'

import transactionRoutes from './routes/transaction.route.js'
import userRoutes from './routes/user.route.js'
import walletRoutes from './routes/wallet.route.js'
import authRoutes from './routes/auth.route.js'
import analyticRoute from './routes/analytics.route.js'
import {apiLimiter} from './middlewares/rateLimit.middleware.js'
import { validateOtpConfig } from './utils/otp.util.js'


const app=express()
app.use(helmet())
const PORT=process.env.PORT||3000

app.use(cors({
    origin:process.env.FRONTEND_URL||'http://localhost:5173',credentials:true
}))

app.use(morgan(':method :url :status :response-time ms',{
    stream:{
        write:(message)=>logger.info(message.trim())
    }
}))

app.use('/api',apiLimiter)
app.use(cookieParser())
app.use(express.json({limit:'1mb'}))

// connectDB()

// Native routes use dedicated revocable bearer tokens, never cookie authentication.
app.use('/api/mobile',mobileRouter)

//reject cross-origin state-changing requests
app.use('/api',(req,res,next)=>{
    const safeMethods=['GET','HEAD','OPTIONS']

    if(safeMethods.includes(req.method))
        return next()
    if(req.headers.origin!==process.env.FRONTEND_URL)
        return res.status(403).json({success:false,message:'Request origin not allowed'})

    next()
})

app.use('/api/companion',companionRoutes)
app.use('/api/transactions',transactionRoutes)
app.use('/api/users',userRoutes)
app.use('/api/wallets',walletRoutes)
app.use('/api/auth',authRoutes)
app.use('/api/analytics',analyticRoute)

app.get('/api/health',(req,res)=>{
    logger.info("Health check api responded succesfully")
    logger.debug(`Env is ${process.env.NODE_ENV}`)
    res.json({
        status:'SUCCESS',
        message:'CoinFlow health api is running smoothly',
        timestamp:new Date().toISOString()
    })
})


// app.listen(PORT,()=>{
//     console.log(`Server is listening on ${PORT}`)
// })
validateOtpConfig()
const startServer=async()=>{
    try {
        await connectDB()
        await Promise.all([AccountSourceIdentity.init(), StatementImport.init(), Transaction.init(), TransactionClassificationRule.init(), CompanionDevice.init(), CompanionAccount.init(), SmsReceipt.init()])
        // Optional dedicated LAN TLS socket for the mobile companion.
        // No browser auth, profile, statements or other routes are exposed here.
        const certPath=process.env.MOBILE_HTTPS_CERT;
        const keyPath=process.env.MOBILE_HTTPS_KEY;
        if(certPath||keyPath){
            if(process.env.NODE_ENV==="production"||!certPath||!keyPath)
                throw new Error("Local mobile HTTPS requires both certificate and key paths in development.");
            const mobileApp=express();
            mobileApp.use(helmet());
            mobileApp.use(morgan(":method :url :status :response-time ms",{stream:{write:message=>logger.info(message.trim())}}));
            mobileApp.use("/api/mobile",apiLimiter,express.json({limit:"16kb"}),mobileRouter);
            const tls=createHttpsServer({cert:readFileSync(certPath),key:readFileSync(keyPath),minVersion:"TLSv1.2"},mobileApp);
            const tlsPort=Number(process.env.MOBILE_HTTPS_PORT||3443);
            if(!Number.isInteger(tlsPort)||tlsPort<1||tlsPort>65535)throw new Error("Invalid mobile HTTPS port.");
            await new Promise((resolve,reject)=>{tls.once("error",reject);tls.listen(tlsPort,process.env.MOBILE_HTTPS_HOST||"0.0.0.0",resolve);});
            logger.info("Local mobile HTTPS listening on port "+tlsPort);
        }
        app.listen(PORT,process.env.BIND_HOST||"0.0.0.0",()=>{
            logger.info(`Server is listening on ${PORT}`)
        })

    } catch (error) {
        logger.error(`Server startup failure: ${error.message}`)
        process.exit(1)
    }
}

startServer()