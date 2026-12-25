// Template compatibility is sample-specific, not a promise for every export.
export const SUPPORTED_PDF_TEMPLATES=Object.freeze([
    {bank:"State Bank of India (SBI)",layout:"SBI text-based account statement"},
    {bank:"Punjab National Bank (PNB)",layout:"PNB ONE statement"},
    {bank:"Axis Bank",layout:"Axis text-based account statement"},
    {bank:"ICICI Bank",layout:"ICICI savings statement"},
    {bank:"UCO Bank",layout:"UCO account statement"},
    {bank:"Union Bank of India",layout:"Union account statement"},
    {bank:"HDFC Bank",layout:"HDFC account statement",note:"Recognized; inconsistent printed summaries are blocked."}
]);
