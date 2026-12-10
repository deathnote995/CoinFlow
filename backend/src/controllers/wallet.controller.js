import Wallet from "../models/Wallet.model.js";
import logger from "../utils/logger.js";
import { ACCOUNT_TYPES, LIQUID_ACCOUNT_TYPES } from "../constants/finance.constants.js";
import { rupeesToPaise } from "../utils/money.util.js";
import { calculateFinancialSummary, getEffectiveThresholdPaise, isLowBalance } from "../services/balance.service.js";

/*
 * Common validation helpers
 */

const isValidId = (id) => typeof id === "string" && /^[a-fA-F0-9]{24}$/.test(id);

const isValidName = (name) => typeof name === "string" && name.trim().length > 0 && name.trim().length <= 100;

const isValidLast4 = (value) => typeof value === "string" && /^\d{4}$/.test(value);

const isValidInstitutionCode = (value) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 50;

const formatWallet = (wallet, user) => {
    const data = wallet.toObject();

    return {
        ...data,
        effectiveThresholdPaise: getEffectiveThresholdPaise(wallet, user),
        isLowBalance: isLowBalance(wallet, user)
    };
};

/*
 * Create wallet manually
 */

export const createWallet = async (req, res) => {
    try {
        const {
            accName,
            accType,
            institutionCode,
            institutionName,
            accountLast4,
            openingBalance,
            balanceAlertThreshold,
            balanceAlertsEnabled
        } = req.body;

        const userId = req.user._id;

        // Validate account name
        if (!isValidName(accName)) 
            return res.status(400).json({ success: false, message: "Invalid account name." });

        // Validate account type
        if (!ACCOUNT_TYPES.includes(accType)) 
            return res.status(400).json({ success: false, message: "Invalid account type." });

        // Validate institution details
        if (institutionCode != null && !isValidInstitutionCode(institutionCode)) 
            return res.status(400).json({ success: false, message: "Invalid institution code." });
        if (institutionName != null && !isValidName(institutionName)) 
            return res.status(400).json({ success: false, message: "Invalid institution name." });

        // Validate last four account digits
        if (accountLast4 != null && !isValidLast4(accountLast4)) 
            return res.status(400).json({ success: false, message: "Account last four digits must contain exactly four numbers." });

        // Validate alert preference
        if (balanceAlertsEnabled !== undefined && typeof balanceAlertsEnabled !== "boolean") 
            return res.status(400).json({ success: false, message: "Invalid balance alert preference." });
        if (balanceAlertsEnabled === true && !LIQUID_ACCOUNT_TYPES.includes(accType)) 
            return res.status(400).json({ success: false, message: "Low balance alerts are supported only for liquid accounts." });

        // Convert rupees into paise
        let openingBalancePaise = null;
        let thresholdPaise = null;

        try {
            if (openingBalance !== undefined && openingBalance !== null) 
                openingBalancePaise = rupeesToPaise(openingBalance);

            if (balanceAlertThreshold !== undefined && balanceAlertThreshold !== null) {
                thresholdPaise = rupeesToPaise(balanceAlertThreshold);
                if (thresholdPaise < 0) 
                    throw new Error("Threshold cannot be negative.");
            }
        } catch {
            return res.status(400).json({ success: false, message: "Invalid opening balance or alert threshold." });
        }

        const now = new Date();
        const hasKnownBalance = openingBalancePaise !== null;

        // Create financial account
        const wallet = await Wallet.create({
            userId,
            accName: accName.trim(),
            accType,
            institutionCode: institutionCode?.trim().toUpperCase() || null,
            institutionName: institutionName?.trim() || null,
            accountLast4: accountLast4 || null,
            identityStatus: "UNVERIFIED",
            currency: "INR",
            discoverySource: "MANUAL",
            openingBalancePaise,
            openingBalanceAsOf: hasKnownBalance ? now : null,
            curBalancePaise: openingBalancePaise,
            balanceStatus: hasKnownBalance ? "MANUAL" : "UNKNOWN",
            balanceAsOf: hasKnownBalance ? now : null,
            balanceAlertThresholdPaise: thresholdPaise,
            balanceAlertsEnabled: balanceAlertsEnabled ?? LIQUID_ACCOUNT_TYPES.includes(accType),
            isActive: true
        });

        logger.info(`Wallet created: ${wallet._id} for user ${userId}`);

        return res.status(201).json({ success: true, message: "Wallet created successfully.", data: formatWallet(wallet, req.user) });

    } catch (error) {
        logger.error(`Wallet creation failed: ${error.message}`);
        return res.status(500).json({ success: false, message: "Unable to create wallet." });
    }
};

/*
 * Retrieve user's wallets
 */

export const getUserWallets = async (req, res) => {
    try {
        const { includeArchived } = req.query;

        if (includeArchived !== undefined && !["true", "false"].includes(includeArchived)) 
            return res.status(400).json({ success: false, message: "Invalid includeArchived parameter." });

        const filter = { userId: req.user._id };

        if (includeArchived !== "true") 
            filter.isActive = true;

        const wallets = await Wallet.find(filter).sort({ createdAt: -1 });

        return res.status(200).json({ success: true, count: wallets.length, data: wallets.map(wallet => formatWallet(wallet, req.user)) });

    } catch (error) {
        logger.error(`Wallet retrieval failed: ${error.message}`);
        return res.status(500).json({ success: false, message: "Unable to retrieve wallets." });
    }
};

/*
 * Update wallet preferences
 */

export const updateWallet = async (req, res) => {
    try {
        const { walletId } = req.params;

        if (!isValidId(walletId)) 
            return res.status(400).json({ success: false, message: "Invalid wallet ID." });

        const wallet = await Wallet.findOne({ _id: walletId, userId: req.user._id, isActive: true });

        if (!wallet) 
            return res.status(404).json({ success: false, message: "Wallet not found." });

        const { accName, balanceAlertsEnabled, balanceAlertThreshold } = req.body;
        const allowedFields = ["accName", "balanceAlertsEnabled", "balanceAlertThreshold"];
        const requestedFields = Object.keys(req.body);

        if (requestedFields.length === 0 || requestedFields.some(field => !allowedFields.includes(field))) 
            return res.status(400).json({ success: false, message: "Invalid or unsupported wallet update." });

        // Update display name
        if (accName !== undefined) {
            if (!isValidName(accName)) 
                return res.status(400).json({ success: false, message: "Invalid account name." });
            wallet.accName = accName.trim();
        }

        // Update alert preference
        if (balanceAlertsEnabled !== undefined) {
            if (typeof balanceAlertsEnabled !== "boolean") 
                return res.status(400).json({ success: false, message: "Invalid balance alert preference." });
            if (balanceAlertsEnabled && !LIQUID_ACCOUNT_TYPES.includes(wallet.accType)) 
                return res.status(400).json({ success: false, message: "Low balance alerts are not supported for this account type." });

            wallet.balanceAlertsEnabled = balanceAlertsEnabled;
        }

        // Update wallet-specific threshold
        if (balanceAlertThreshold !== undefined) {
            if (balanceAlertThreshold === null) wallet.balanceAlertThresholdPaise = null;
            else {
                try {
                    const threshold = rupeesToPaise(balanceAlertThreshold);

                    if (threshold < 0) 
                        throw new Error("Invalid threshold.");

                    wallet.balanceAlertThresholdPaise = threshold;
                } catch {
                    return res.status(400).json({ success: false, message: "Invalid balance alert threshold." });
                }
            }
        }

        await wallet.save();

        logger.info(`Wallet updated: ${walletId}`);

        return res.status(200).json({ success: true, message: "Wallet updated successfully.", data: formatWallet(wallet, req.user) });

    } catch (error) {
        logger.error(`Wallet update failed: ${error.message}`);
        return res.status(500).json({ success: false, message: "Unable to update wallet." });
    }
};

/*
 * Archive wallet without deleting its history
 */

export const archiveWallet = async (req, res) => {
    try {
        const { walletId } = req.params;

        if (!isValidId(walletId)) return res.status(400).json({ success: false, message: "Invalid wallet ID." });

        const wallet = await Wallet.findOneAndUpdate(
            { _id: walletId, userId: req.user._id, isActive: true },
            { $set: { isActive: false, archivedAt: new Date() } },
            { new: true, runValidators: true }
        );

        if (!wallet) return res.status(404).json({ success: false, message: "Active wallet not found." });

        logger.info(`Wallet archived: ${walletId}`);

        return res.status(200).json({ success: true, message: "Wallet archived successfully.", data: formatWallet(wallet, req.user) });

    } catch (error) {
        logger.error(`Wallet archive failed: ${error.message}`);
        return res.status(500).json({ success: false, message: "Unable to archive wallet." });
    }
};

/*
 * Financial dashboard summary
 */

export const getDashboardSummary = async (req, res) => {
    try {
        const wallets = await Wallet.find({ userId: req.user._id, isActive: true });
        const summary = calculateFinancialSummary(wallets);

        // Group accounts by institution
        const institutionMap = new Map();

        for (const wallet of wallets) {
            const institutionKey = wallet.institutionCode || wallet.institutionName?.trim().toUpperCase() || `UNASSIGNED:${wallet._id}`;

            if (!institutionMap.has(institutionKey)) institutionMap.set(institutionKey, {
                institutionCode: wallet.institutionCode,
                institutionName: wallet.institutionName || wallet.institutionCode || wallet.accName,
                wallets: []
            });

            institutionMap.get(institutionKey).wallets.push(wallet);
        }

        const institutions = Array.from(institutionMap.values()).map(group => ({
            institutionCode: group.institutionCode,
            institutionName: group.institutionName,
            summary: calculateFinancialSummary(group.wallets),
            wallets: group.wallets.map(wallet => formatWallet(wallet, req.user))
        }));

        return res.status(200).json({ success: true, data: { ...summary, institutions, allAssets: wallets.map(wallet => formatWallet(wallet, req.user)) } });

    } catch (error) {
        logger.error(`Dashboard summary failed: ${error.message}`);
        return res.status(500).json({ success: false, message: "Unable to retrieve financial summary." });
    }
};



// import User from "../models/User.model.js";
// import Wallet from "../models/Wallet.model.js";
// import logger from "../utils/logger.js";

// //Create wallet/asset
// export const createWallet=async(req,res)=>{
//     try{

//         // const {userId,accName,accNumber,currentBalance,accType,metadata}=req.body
//         const {accName,accNumber,currentBalance,accType,metadata}=req.body
//         const userId=req.user._id
        
//         if(!userId||!accName||!accNumber||!accType)
//             return res.status(400).json({success:false,message:'userId, AccountName,Number,Type are necessay feilds'}) 
        
//         const user=await User.findById(userId)
//         if(!user)
//             return res.status(404).json({success:false,message:'Associated user not found'})
        
//         const wallet=await Wallet.create({userId,accName,accNumber,curBalance:currentBalance||0,accType,metadata:metadata||{}})
//         logger.info(`Wallet created successfully: ${accName} for user ${userId}`)
//         return res.status(201).json({success:true,message:'Wallet creation successfull',data:wallet})

//     } catch(error){
//         logger.error(`Error while wallet creation: ${error.message}`)
//         return res.status(500).json({success:false,message:'Some server error while wallet creation',error:error.message})
//     }
// }

// // Fetch all wallets and assets belonging to a specific user
// export const getUserWallets = async (req, res) => {
//     try {
//         // const { userId } = req.params;
//         const userId=req.user._id

//         const wallets = await Wallet.find({ userId, isActive: true });
//         return res.status(200).json({
//             success: true,
//             count: wallets.length,
//             data: wallets
//         });
//     } catch (error) {
//         logger.error(`Error fetching user wallets: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Some Server error occured', error: error.message });
//     }
// }

// // Aggregated summary for the dashboard KPI ribbon (Net Worth, FD counts, SIP counts)
// export const getDashboardSummary = async (req, res) => {
//     try {
//         // const { userId } = req.params;
//         const userId=req.user._id

//         const wallets = await Wallet.find({ userId, isActive: true });

//         let totalNetWorth = 0;
//         let activeWalletsCount = 0;
//         let runningFDsCount = 0;
//         let activeSIPsCount = 0;

//         wallets.forEach(wallet => {
//             totalNetWorth += wallet.curBalance || 0;

//             if (['Savings', 'Current', 'Cash', 'CreditCard'].includes(wallet.accountType)) {
//                 activeWalletsCount++;
//             } else if (wallet.accountType === 'FD') {
//                 runningFDsCount++;
//             } else if (wallet.accountType === 'MutualFund_SIP') {
//                 activeSIPsCount++;
//             }
//         });

//         return res.status(200).json({
//             success: true,
//             data: {
//                 totalNetWorth,
//                 activeWalletsCount,
//                 runningFDsCount,
//                 activeSIPsCount,
//                 allAssets: wallets
//             }
//         });
//     } catch (error) {
//         logger.error(`Error generating dashboard summary: ${error.message}`);
//         return res.status(500).json({ success: false, message: 'Some Server error occured', error: error.message });
//     }
// }
