import Wallet from "../models/Wallet.model.js";
import AccountSourceIdentity from "../models/AccountSourceIdentity.model.js";
import { discoverStatementAccount } from "../utils/statementAccountDiscovery.util.js";
import { generateAccountIdentityKey, normalizeAccountEvidence } from "../utils/accountIdentity.util.js";

export async function resolveStatementAccount({userId,accountHint,evidence=null}) {
    if(!userId) throw new Error("Authenticated user is required.");
    const wallets=await Wallet.find({userId,accType:{$in:["BankAccount","Savings","Current","Salary"]}})
        .select("_id accName accType institutionCode institutionName accountLast4 identityStatus isActive curBalancePaise balanceStatus").lean();
    const compatible=wallets.filter(w=>
        (!accountHint.institutionCode||!w.institutionCode||accountHint.institutionCode===w.institutionCode)&&
        (!accountHint.accountLast4||!w.accountLast4||accountHint.accountLast4===w.accountLast4));
    const base=discoverStatementAccount({accountHint,wallets:compatible});
    const asCandidate=w=>({walletId:String(w._id),accName:w.accName,accType:w.accType,institutionCode:w.institutionCode,
        accountLast4:w.accountLast4,isActive:w.isActive});
    const strong=Boolean(evidence?.stableAccountId);
    if(strong){
        const identityKey=generateAccountIdentityKey(String(userId),normalizeAccountEvidence(evidence));
        const binding=await AccountSourceIdentity.findOne({userId,identityKey}).select("walletId").lean();
        if(binding) {
            const wallet=compatible.find(w=>String(w._id)===String(binding.walletId));
            return {...base,status:wallet?.isActive?"EXISTING_ACCOUNT":"ARCHIVED_MATCH",
                recommendedWalletId:wallet?.isActive?String(wallet._id):null,
                candidates:wallet?.isActive?[asCandidate(wallet)]:[],archivedCandidates:wallet&&!wallet.isActive?[asCandidate(wallet)]:[],
                proposedWallet:null,canCreate:false,identityBound:true};
        }
    }
    const active=compatible.filter(w=>w.isActive);
    const archived=compatible.filter(w=>!w.isActive&&w.institutionCode===accountHint.institutionCode&&w.accountLast4===accountHint.accountLast4);
    return {...base,candidates:active.map(asCandidate),archivedCandidates:archived.map(asCandidate),
        recommendedWalletId:active.length===1?String(active[0]._id):null,
        status:archived.length?"ARCHIVED_MATCH":active.length>1?"AMBIGUOUS_MATCH":active.length===1?"EXISTING_ACCOUNT":strong?"NEW_ACCOUNT":"INSUFFICIENT_IDENTITY",
        canCreate:strong&&!archived.length,
        proposedWallet:strong?{...base.proposedWallet,
            accName:`${evidence.institutionName} ${evidence.accType} •${evidence.accountLast4}`,accType:evidence.accType}:null};
}
