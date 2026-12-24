import logger from "../utils/logger.js";
import { TransactionError } from "../services/transaction.service.js";
import { getTransactionReview, resolveTransactionReview } from "../services/transactionReview.service.js";

function handleError(res, error) {
    if (error instanceof TransactionError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    logger.error(`Transaction review failed: ${error.name} (${error.code ?? "NO_CODE"})`);
    return res.status(500).json({ success: false, message: "Unable to complete transaction review." });
}

export async function getReview(req, res) {
    try {
        const data = await getTransactionReview({ userId: req.user._id, transactionId: req.params.transactionId });
        res.set("Cache-Control", "no-store");
        return res.status(200).json({ success: true, data });
    } catch (error) { return handleError(res, error); }
}

export async function resolveReview(req, res) {
    try {
        const data = await resolveTransactionReview({
            userId: req.user._id, transactionId: req.params.transactionId, input: req.body
        });
        res.set("Cache-Control", "no-store");
        return res.status(200).json({ success: true, data });
    } catch (error) { return handleError(res, error); }
}
