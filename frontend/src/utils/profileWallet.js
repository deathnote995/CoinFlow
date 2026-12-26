import { formatMoney } from "./money.js";

const accountLabels = {
  BankAccount: "Bank account",
  Savings: "Savings account",
  Current: "Current account",
  Salary: "Salary account",
  Cash: "Cash",
  Wallet: "Digital wallet",
  CreditCard: "Credit card",
  FD: "Fixed deposit",
  RD: "Recurring deposit",
  MutualFund: "Mutual fund",
  Equity: "Equity",
  Investment: "Investment"
};

/** Use the canonical account API fields. An unknown balance is not zero. */
export function profileWalletDetails(wallet) {
  const amount = wallet.curBalancePaise;
  const card = wallet.accType === "CreditCard";
  const credit = card && Number.isSafeInteger(amount) && amount < 0;

  return {
    id: wallet._id,
    name: wallet.accName || "Unnamed account",
    type: accountLabels[wallet.accType] || wallet.accType || "Account",
    last4: /^\d{4}$/.test(String(wallet.accountLast4 ?? "")) ? String(wallet.accountLast4) : null,
    balanceLabel: card ? (credit ? "Credit balance" : "Outstanding balance") : "Current balance",
    balance: formatMoney(credit ? Math.abs(amount) : amount),
    status: wallet.balanceStatus || null,
    availableBalance: Number.isSafeInteger(wallet.availableBalancePaise)
      ? formatMoney(wallet.availableBalancePaise) : null
  };
}
