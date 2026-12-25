import { apiRequest } from "./apiClient.js";

export async function fetchTransactionHistory(
    filters = {},
    signal
) {

    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(filters)) {

        if (
            value !== undefined &&
            value !== null &&
            value !== ""
        ) {
            params.set(key, String(value));
        }

    }

    const query = params.toString();

    return apiRequest(
        `/transactions${query ? `?${query}` : ""}`,
        {
            protectedRequest: true,
            signal
        }
    );

}


export async function createManualTransaction(payload) {

    const response = await apiRequest(
        "/transactions",
        {
            method: "POST",
            payload,
            protectedRequest: true
        }
    );

    return response.data;

}


export async function createTransfer(payload) {

    const response = await apiRequest(
        "/transactions/transfer",
        {
            method: "POST",
            payload,
            protectedRequest: true
        }
    );

    return response.data;

}

export async function updateClassification(id,payload) {
    const response=await apiRequest("/transactions/"+encodeURIComponent(id)+"/classification",{
        method:"PATCH",payload,protectedRequest:true
    });
    return response.data;
}
export async function reclassifyLegacy() {
    const response=await apiRequest("/transactions/classification/reclassify",{
        method:"POST",payload:{},protectedRequest:true,timeoutMs:45000
    });
    return response.data;
}

export async function classifyAmbiguous() {
    const response=await apiRequest("/transactions/classification/local-ai",{
        method:"POST",payload:{consent:true},protectedRequest:true,timeoutMs:55000
    });
    return response.data;
}
