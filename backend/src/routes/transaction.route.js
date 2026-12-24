import express from 'express'
import { bulkCreateTransactions, createTransaction, getFilteredWalletTransactions, createTransfer } from '../controllers/transaction.controller.js'
import { getReview, resolveReview } from '../controllers/transactionReview.controller.js'
import { inspectStatementUpload, previewStatementUpload } from '../controllers/statementUpload.controller.js'
import { protect } from '../middlewares/auth.middleware.js'

const router=express.Router()

router.use(protect)

// POST /api/transactions - Record a new income/expense & update wallet balance
router.post('/',createTransaction)
router.post('/transfer',createTransfer)
router.post('/bulk',bulkCreateTransactions)
router.post('/statements/inspect',inspectStatementUpload)
router.post('/statements/preview',previewStatementUpload)

// GET /api/transactions/wallet/:walletId - Fetch transaction history for a specific wallet
router.get('/',getFilteredWalletTransactions)
router.get('/:transactionId/review',getReview)
router.patch('/:transactionId/review',resolveReview)

export default router

