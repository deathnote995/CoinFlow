import { apiRequest } from "./apiClient.js";


export const fetchWallets = (
    includeArchived = false
) => {

    return apiRequest(
        `/wallets?includeArchived=${includeArchived}`,
        {
            protectedRequest: true
        }
    );
};


export const createWallet = (payload) => {

    return apiRequest("/wallets", {

        method: "POST",

        payload,

        protectedRequest: true

    });
};


export const updateWallet = (walletId, payload) => {

    return apiRequest(`/wallets/${walletId}`, {

        method: "PATCH",

        payload,

        protectedRequest: true

    });
};


export const archiveWallet = (walletId) => {

    return apiRequest(`/wallets/${walletId}/archive`, {

        method: "PATCH",

        protectedRequest: true

    });
};


export const fetchWalletSummary = () => {

    return apiRequest("/wallets/dashboard-summary", {

        protectedRequest: true

    });
};