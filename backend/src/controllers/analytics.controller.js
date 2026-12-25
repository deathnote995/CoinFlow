import Transaction from "../models/Transaction.model.js";
import logger from "../utils/logger.js";
import { AnalyticsInputError, parseAnalyticsFilters, buildAnalyticsPipeline, normalizeAnalytics } from "../utils/analytics.util.js";

// Dependency injection keeps validation, security scope and response testable
// without connecting the test suite to a real user's financial database.
export function createAnalyticsController({model=Transaction,log=logger}={}) {
    return async function getAnalyticsSummary(req,res) {
        res.set("Cache-Control","no-store");
        if (!req.user?._id) return res.status(401).json({success:false,message:"Authentication required."});
        try {
            const {match,filters}=parseAnalyticsFilters(req.query,req.user._id);
            const [facet]=await model.aggregate(buildAnalyticsPipeline(match,filters.granularity)).option({maxTimeMS:10000});
            const data=normalizeAnalytics(facet,filters);
            return res.status(200).json({success:true,data});
        } catch(error) {
            if(error instanceof AnalyticsInputError) return res.status(error.status).json({success:false,message:error.message});
            // No raw database exception, query, narration or sensitive IDs in response/logs.
            log.error("Analytics query failed: "+(error?.name??"Error"));
            return res.status(500).json({success:false,message:"Unable to load transaction analytics. Retry or select a shorter date range."});
        }
    };
}
export const getAnalyticsSummary = createAnalyticsController();
