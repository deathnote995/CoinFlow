import TransactionClassificationRule from "./models/TransactionClassificationRule.model.js";
import './config/env.js'
// import dotenv from 'dotenv'
// dotenv.config()
import cors from 'cors'
import express, { json } from 'express'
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

//reject cross-origin state-changing requests
app.use('/api',(req,res,next)=>{
    const safeMethods=['GET','HEAD','OPTIONS']

    if(safeMethods.includes(req.method))
        return next()
    if(req.headers.origin!==process.env.FRONTEND_URL)
        return res.status(403).json({success:false,message:'Request origin not allowed'})

    next()
})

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
        await Promise.all([AccountSourceIdentity.init(), StatementImport.init(), Transaction.init(), TransactionClassificationRule.init()])
        app.listen(PORT,()=>{
            logger.info(`Server is listening on ${PORT}`)
        })

    } catch (error) {
        logger.error(`Server startup failure: ${error.message}`)
        process.exit(1)
    }
}

startServer()