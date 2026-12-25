import {apiRequest} from "./apiClient.js";
import {validateAnalyticsResponse} from "../utils/analytics.js";

export async function fetchAnalytics(filters,signal){
    const params=new URLSearchParams(filters);
    const response=await apiRequest("/analytics/summary?"+params.toString(),{protectedRequest:true,signal});
    return validateAnalyticsResponse(response);
}
