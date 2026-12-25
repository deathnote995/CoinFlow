// Only explicit narration cues and recognized merchants establish a category.
// Bank names, payment rails and arbitrary person names are not merchants.
const merchants = [
    ["Swiggy","Food",/\bswiggy\b/i],["Zomato","Food",/\bzomato\b/i],["McDonalds","Food",/\bmcdonald'?s\b/i],
    ["Dominos","Food",/\bdomino'?s\b/i],["Starbucks","Food",/\bstarbucks\b/i],
    ["Blinkit","Groceries",/\bblinkit\b/i],["Zepto","Groceries",/\bzepto\b/i],["Instamart","Groceries",/\binstamart\b/i],
    ["Uber","Transport",/\buber\b/i],["Ola","Transport",/\bola(?:\s+cabs)?\b/i],["Rapido","Transport",/\brapido\b/i],
    ["DMRC","Transport",/\bdmrc(?:upi)?\b|\bdelhi metro\b/i],["IRCTC","Transport",/\b(?:irctc|indian railways)\b/i],
    ["Indian Oil","Transport",/\b(?:iocl|indian oil)\b/i],["HPCL","Transport",/\bhpcl\b/i],["BPCL","Transport",/\bbpcl\b/i],
    ["Amazon","Shopping",/\bamazon(?:\s+pay)?\b/i],["Flipkart","Shopping",/\bflipkart\b/i],["Myntra","Shopping",/\bmyntra\b/i],
    ["Meesho","Shopping",/\bmeesho\b/i],["AJIO","Shopping",/\bajio\b/i],["Decathlon","Shopping",/\bdecathlon\b/i],
    ["Netflix","Entertainment",/\bnetflix\b/i],["Spotify","Entertainment",/\bspotify\b/i],["Hotstar","Entertainment",/\bhotstar\b/i],
    ["BookMyShow","Entertainment",/\bbookmyshow\b/i],["PVR","Entertainment",/\bpvr\b/i],
    ["Zerodha","Investment",/\bzerodha\b/i],["Groww","Investment",/\bgroww\b/i],["Upstox","Investment",/\bupstox\b/i]
];
const rules=[
    ["Investment",/\b(?:mutual\s*fund|mf\s*sip|sip|ppf|fd creation|fixed deposit|recurring deposit)\b|\b[a-z]{2,}mfsip\b/i],
    ["Cash withdrawal",/\b(?:cash withdrawal|atm withdrawal|atm wd|nfs withdrawal|atm cash|vat\/mat\/nfs)\b/i],
    ["Bank charges",/\b(?:service charges?|bank charges?|annual fee|card fee|sms charges?|atm charges?|late fee|minimum balance charges?|gst on charges)\b/i],
    ["Food",/\b(?:restaurant|bakery|cafe|canteen)\b/i],
    ["Groceries",/\b(?:grocery|groceries|supermarket)\b/i],
    ["Transport",/\b(?:petrol|diesel|fuel|toll|metro fare|parking fee)\b/i],
    ["Utilities",/\b(?:electricity|water bill|broadband|gas bill|mobile recharge|bescom)\b/i],
    ["Healthcare",/\b(?:hospital|pharmacy|clinic|diagnostic lab)\b/i],
    ["Education",/\b(?:school fee|tuition fee|college fee)\b/i],
    ["Insurance",/\b(?:insurance premium|lic premium)\b/i]
];
const spending = new Set(["Food","Groceries","Transport","Shopping","Utilities","Entertainment","Healthcare","Education","Insurance","Bank charges"]);
const normalized = s => String(s??"").normalize("NFKC").replace(/[_/|:-]+/g," ").replace(/\s+/g," ").trim();
export function identifyMerchant(description) {
    const text=normalized(description);
    const matched=merchants.filter(([, , pattern])=>pattern.test(text));
    return matched.length===1?matched[0][0]:null;
}
export function classifyTransaction(description="",direction) {
    const text=normalized(description);
    const matched=merchants.filter(([, , pattern])=>pattern.test(text));
    const merchant=matched.length===1?matched[0][0]:null;
    const hinted=rules.find(([,pattern])=>pattern.test(text))?.[0];
    let category=hinted??(matched.length===1?matched[0][1]:"General");
    let type="unclassified";
    if(direction==="CREDIT"){
        if(/\b(?:refund|reversal|reversed|chargeback)\b/i.test(text)){type="refund";if(category==="General")category="Refund";}
        else if(/\b(?:salary|payroll)\b/i.test(text)){type="income";category="Salary";}
        else if(/\b(?:interest credit|interest paid|interest earned|int paid|int pd|savings interest|dividend)\b/i.test(text)){type="income";category="Investment income";}
    }else if(direction==="DEBIT"&&spending.has(category))type="expense";
    return {merchant,category,type};
}
export const autoCategorizeTransaction=(description="",merchant="")=>classifyTransaction(description+" "+merchant).category;
