export const LIQUID_TYPES = ["BankAccount", "Savings", "Current", "Salary", "Cash", "Wallet"];
export const TRANSACTION_TYPES = ["income", "expense", "refund", "transfer", "adjustment", "unclassified"];
export const SOURCES = ["MANUAL", "SMS", "STATEMENT", "CAS", "EMAIL", "AA"];

export function isValidAmount(value) {
  return typeof value === "string" && /^\d+(\.\d{1,2})?$/.test(value) &&
    value.length <= 18 && BigInt(value.replace(".", "")) > 0n;
}

export function formatPaise(value) {
  return Number.isSafeInteger(value)
    ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value / 100)
    : "Unknown";
}

// The selected calendar days are Indian banking dates; upper end is exclusive.
export function makeDateFilters(start, end) {
  const filters = {};
  if (start && end && start > end) throw new Error("Start date must not be after end date.");
  if (start) filters.startDate = new Date(start + "T00:00:00+05:30").toISOString();
  if (end) {
    const nextDayUtc = new Date(end + "T00:00:00Z");
    nextDayUtc.setUTCDate(nextDayUtc.getUTCDate() + 1);
    filters.endDate = new Date(nextDayUtc.toISOString().slice(0, 10) + "T00:00:00+05:30").toISOString();
  }
  return filters;
}

export function displayLedgerDate(tx) {
  const date = new Date(tx.date);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", dateStyle: "medium",
    ...(tx.datePrecision !== "DATE" ? { timeStyle: "medium" } : {})
  }).format(date);
}

// Only pair two matching legs that are both on this page. Never fabricate a missing leg.
export function groupLedgerEntries(entries) {
  const groups = new Map();
  for (const tx of entries) {
    if (tx.type === "transfer" && tx.transferGroupId) {
      const group = groups.get(tx.transferGroupId) || [];
      group.push(tx);
      groups.set(tx.transferGroupId, group);
    }
  }
  const seen = new Set();
  return entries.flatMap(tx => {
    const group = tx.type === "transfer" && tx.transferGroupId
      ? groups.get(tx.transferGroupId) : null;
    if (group?.length === 2) {
      const debit = group.find(t => t.direction === "DEBIT");
      const credit = group.find(t => t.direction === "CREDIT");
      if (debit && credit && debit.amountPaise === credit.amountPaise &&
          String(debit.relatedWalletId) === String(credit.walletId) &&
          String(credit.relatedWalletId) === String(debit.walletId)) {
        if (seen.has(tx.transferGroupId)) return [];
        seen.add(tx.transferGroupId);
        return [{ key: tx.transferGroupId, tx: debit, paired: credit }];
      }
    }
    return [{ key: tx._id, tx, paired: null }];
  });
}

// Group the already paginated rows by Indian banking month or year.
// Preserve the transfer-pair semantics and never imply a full-month total
// when only part of the month is loaded.
export function groupLedgerByPeriod(entries, grouping="month"){
  const yearOnly=grouping==="year";
  const format=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",year:"numeric",...(yearOnly?{}:{month:"long"})});
  const keyFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",...(yearOnly?{}:{month:"2-digit"})});
  const groups=new Map();
  for(const entry of groupLedgerEntries(entries)){
    const date=entry.tx.date==null?new Date(NaN):new Date(entry.tx.date);
    let id="unknown",label="Date unavailable";
    if(Number.isFinite(date.getTime())){
      const parts=Object.fromEntries(keyFormat.formatToParts(date).map(({type,value})=>[type,value]));
      id=yearOnly?parts.year:parts.year+"-"+parts.month;
      label=format.format(date);
    }
    if(!groups.has(id))groups.set(id,{key:id,label,entries:[]});
    groups.get(id).entries.push(entry);
  }
  return [...groups.values()].sort((a,b)=>a.key==="unknown"?1:b.key==="unknown"?-1:b.key.localeCompare(a.key));
}
