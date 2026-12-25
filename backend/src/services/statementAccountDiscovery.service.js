import Wallet from "../models/Wallet.model.js";

import {
    discoverStatementAccount
} from "../utils/statementAccountDiscovery.util.js";

export const resolveStatementAccount = async ({
    userId,
    accountHint
}) => {

    if (!userId) {

        throw new Error(
            "Authenticated user is required."
        );

    }

    const wallets = await Wallet.find({

        userId,

        accType: {
            $in: [
                "BankAccount",
                "Savings",
                "Current",
                "Salary"
            ]
        }

    })
        .select(
            "_id accName accType " +
            "institutionCode institutionName " +
            "accountLast4 identityStatus " +
            "isActive curBalancePaise balanceStatus"
        )
        .lean();

    return discoverStatementAccount({

        accountHint,

        wallets

    });

};