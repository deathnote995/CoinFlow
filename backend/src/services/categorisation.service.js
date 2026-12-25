// Rule engine version. Increment when rules change; existing automatic
// classifications are upgraded once without touching user corrections.
export const CLASSIFIER_VERSION = 2;
// Only explicit narration cues and recognized merchants establish a category.
// Bank names, payment rails and arbitrary person names are not merchants.
const merchants = [
    ["BigBasket","Groceries",/\b(?:big\s*basket|bbdaily)\b/i],
    ["DMart","Groceries",/\b(?:d\s*mart|avenue supermarts)\b/i],
    ["Reliance Fresh","Groceries",/\b(?:reliance fresh|smart bazaar|jiomart)\b/i],
    ["KFC","Food",/\bkfc\b/i],["Pizza Hut","Food",/\bpizza\s*hut\b/i],
    ["Burger King","Food",/\bburger\s*king\b/i],["Subway","Food",/\bsubway restaurant\b/i],
    ["Haldirams","Food",/\bhaldiram'?s?\b/i],["Bikanervala","Food",/\bbikaner\s*vala\b/i],
    ["MakeMyTrip","Travel",/\b(?:make\s*my\s*trip|makemytrip)\b/i],
    ["Goibibo","Travel",/\bgoibibo\b/i],["RedBus","Travel",/\bred\s*bus\b/i],
    ["IndiGo","Travel",/\b(?:indigo airlines|interglobe aviation|goindigo)\b/i],
    ["Air India","Travel",/\bair\s*india\b/i],["OYO","Travel",/\boyo(?: rooms)?\b/i],
    ["Nykaa","Shopping",/\bnykaa\b/i],["Croma","Shopping",/\bcroma\b/i],
    ["Trends","Shopping",/\breliance trends\b/i],["Tata CLiQ","Shopping",/\btata\s*cliq\b/i],
    ["Jio","Utilities",/\b(?:reliance jio|jiopaybill|jio recharge|jio prepaid|jiofiber)\b/i],
    ["Airtel","Utilities",/\b(?:airtel prepaid|airtel broadband|airtel recharge|bharti airtel|airtel billpay)\b/i],
    ["BSNL","Utilities",/\bbsnl\b/i],["Tata Power","Utilities",/\btata power\b/i],
    ["BSES","Utilities",/\bbses\b/i],["MSEDCL","Utilities",/\bmsedcl\b/i],
    ["Apollo Pharmacy","Healthcare",/\bapollo pharmacy\b/i],["Tata 1mg","Healthcare",/\b(?:tata 1mg|1mg)\b/i],
    ["PharmEasy","Healthcare",/\bpharmeasy\b/i],["Netmeds","Healthcare",/\bnetmeds\b/i],
    ["Cultfit","Fitness",/\b(?:cultfit|cult fit)\b/i],["Apple Music","Entertainment",/\bapple music\b/i],
    ["Google Play","Entertainment",/\bgoogle play\b/i],["YouTube Premium","Entertainment",/\byoutube premium\b/i],
    ["CAMS","Investment",/\b(?:cams mutual fund|cams mf)\b/i],["KFintech","Investment",/\bkfintech\b/i],
    ["Angel One","Investment",/\bangel one\b/i],["INDmoney","Investment",/\bindmoney\b/i],

    ["Swiggy","Food",/\bswiggy(?:upi|in|ltd|limited|merchant)?\b/i],["Zomato","Food",/\bzomato(?:upi|in|ltd|limited|merchant)?\b/i],["McDonalds","Food",/\bmcdonald'?s\b/i],
    ["Dominos","Food",/\bdomino'?s\b/i],["Starbucks","Food",/\bstarbucks\b/i],
    ["Blinkit","Groceries",/\bblinkit(?:upi|ltd|limited)?\b/i],["Zepto","Groceries",/\bzepto\b/i],["Instamart","Groceries",/\binstamart\b/i],
    ["Uber","Transport",/\buber\b/i],["Ola","Transport",/\b(?:ola cabs|olacabs|ola money ride|ola ride)\b/i],["Rapido","Transport",/\brapido\b/i],
    ["DMRC","Transport",/\bdmrc(?:upi)?\b|\bdelhi metro\b/i],["IRCTC","Transport",/\b(?:irctc|indian railways)\b/i],
    ["Indian Oil","Transport",/\b(?:iocl|indian oil)\b/i],["HPCL","Transport",/\bhpcl\b/i],["BPCL","Transport",/\bbpcl\b/i],
    ["Amazon","Shopping",/\bamazon\b(?!\s+pay\s+(?:wallet|transfer|load))/i],["Flipkart","Shopping",/\bflipkart(?:upi|internet|payments)?\b/i],["Myntra","Shopping",/\bmyntra\b/i],
    ["Meesho","Shopping",/\bmeesho\b/i],["AJIO","Shopping",/\bajio\b/i],["Decathlon","Shopping",/\bdecathlon\b/i],
    ["Netflix","Entertainment",/\bnetflix\b/i],["Spotify","Entertainment",/\bspotify\b/i],["Hotstar","Entertainment",/\bhotstar\b/i],
    ["BookMyShow","Entertainment",/\bbookmyshow\b/i],["PVR","Entertainment",/\bpvr\b/i],
    ["Zerodha","Investment",/\bzerodha\b/i],["Groww","Investment",/\bgroww\b/i],["Upstox","Investment",/\bupstox\b/i]
];
const rules=[
    ["Bank charges",/\b(?:sms alert charges?|sms chg|smsalrtfee|smsalrt chg|debit card(?: annual)? charges?|atm(?: txn)? (?:fee|chg)|neft charges?|imps charges?|ach return charges?|chrg|chgs|chg rec|penalty charges?|gst charges?|consolidated charges|maintenance fee|financial charges|bank charge)\b/i],
    ["Credit card payment",/\b(?:credit card (?:bill|payment|repayment|autopay)|cc bill|cc payment|card repayment|cred(?: club)? credit card|ccard payment)\b/i],
    ["Loan payment",/\b(?:loan emi|loan repayment|loan instalment|loan installment|emi repayment|loan recovery|nach loan|ecs loan|loan disbursement)\b/i],
    ["Wallet top-up",/\b(?:wallet (?:load|top ?up|recharge|transfer)|add(?:ed)? money to wallet|paytm wallet|amazon pay wallet)\b/i],
    ["Cash deposit",/\b(?:cash dep(?:osit)?|cdm deposit|cash remittance|by cash|cash paid in|cash dep by|cash deposited)\b/i],
    ["Cash withdrawal",/\b(?:atm(?: wd| wdl| withdraw(?:al)?| cash)|cash wdl|cash withdrawal|nfs atm|cash w\/d|atm debit|cwdr|atm wdr|atm w d|atw|cash wdl|cash w d|cash wdl atm)\b/i],
    ["Investment",/\b(?:mfsip|mf sip|sip purchase|mf purchase|mutual fund|investment redemption|mf redemption|demat transfer|fd booking|rd installment|fixed deposit|recurring deposit|sukanya samriddhi|nps contribution)\b/i],
    ["Housing",/\b(?:house rent|rent payment|monthly rent|maintenance society|housing society maintenance)\b/i],
    ["Travel",/\b(?:hotel booking|flight booking|air ticket|bus ticket|rail ticket|resort|guest house)\b/i],
    ["Food",/\b(?:dhaba|biryani|pizza|burger|sweets|food court|food delivery|juice shop|tea stall|tiffin|mess fee|ice cream|catering|bakers|bakehouse|restaurant|restaurants|cafeteria)\b/i],
    ["Groceries",/\b(?:kirana|kiryana|general store| provision store|provisions|vegetable store|fruit store|milk dairy|dairy products|super mart|supermarket|grocery store)\b/i],
    ["Healthcare",/\b(?:medical store|medicals|chemist|diagnostics|pathology|dental|dentist|physiotherapy|nursing home|healthcare|pharma)\b/i],
    ["Shopping",/\b(?:garments|footwear|cloth store|textiles|jewellery|jewelry|electronics store|stationery shop|departmental store|shopping mall)\b/i],
    ["Utilities",/\b(?:billdesk (?:electricity|water|gas|broadband)|electricity bill|electric board|electricity board|discom|water charges|broadband bill|piped gas|lpg booking|lpg refill|fastag recharge|mobile bill|mobile recharge|dth recharge)\b/i],
    ["Transport",/\b(?:fuel station|filling station|petrol pump|service station|fastag toll|toll plaza|metro recharge|cab fare|auto fare|parking charges|parking ticket)\b/i],
    ["Education",/\b(?:school fees?|college fees?|university fees?|coaching centre|tuition fees?|course fee|exam fee|admission fee)\b/i],
    ["Fitness",/\b(?:gym membership|fitness centre|fitness center|yoga class)\b/i],
    ["Personal care",/\b(?:salon|beauty parlour|barber shop|spa treatment)\b/i],
    ["Entertainment",/\b(?:movie ticket|cinema ticket|ott subscription|music subscription|theatre ticket)\b/i],
    ["Taxes",/\b(?:income tax|advance tax|property tax|gst payment|tds payment)\b/i],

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
const spending = new Set(["Food","Groceries","Transport","Shopping","Utilities","Entertainment","Healthcare","Education","Insurance","Bank charges","Housing","Travel","Personal care","Fitness","Taxes","Other purchases"]);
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
    // Payment rail and bank names do not establish the purpose. Refunds and
    // credit earnings need explicit evidence; a loan or transfer is not income.
    const movement=["Investment","Cash withdrawal","Cash deposit","Credit card payment","Wallet top-up","Loan payment"].includes(category);
    if(direction==="CREDIT"){
        if(/\b(?:refund|reversal|reversed|chargeback|cashback|rev txn|txn rev)\b/i.test(text)){
            type="refund";if(category==="General"||movement)category="Refund";
        }
        else if(!movement&&/\b(?:salary|payroll|sal credit|salary cr|salary payment|wages credit)\b/i.test(text)){type="income";category="Salary";}
        else if(!movement&&/\b(?:interest credit|interest paid|interest earned|int paid|int pd|int cr|int credit|sb interest|savings interest|credit interest|dividend|interest on savings|interest posting|sbint|intpd|intcr|int\.\s*pd|int\.\s*cr|interest)\b/i.test(text)){type="income";category="Investment income";}
        else if(!movement&&/\b(?:pension credit|pension payment|pension cr)\b/i.test(text)){type="income";category="Pension";}
        else if(!movement&&/\b(?:rent received|rental income|rent credit)\b/i.test(text)){type="income";category="Rent";}
    }else if(direction==="DEBIT"&&spending.has(category))type="expense";
    // Explicit merchant card purchase without an identifiable merchant still
    // establishes spend. Never apply this to bare UPI/NEFT/IMPS/VPA narration.
    else if(direction==="DEBIT"&&!movement&&category==="General"&&/\b(?:pos(?: purchase| txn| debit| transaction)?|ecom(?: purchase| txn)?|card purchase|merchant payment|upi merchant payment|upi p2m)\b/i.test(text)){
        type="expense";category="Other purchases";
    }
    return {merchant,category,type};
}
// Payment channel is separate from economic purpose. It is useful even
// when a UPI counterparty's name gives no reliable expense category.
export const PAYMENT_CHANNELS=["UPI","CARD","BANK_TRANSFER","ATM_CASH","AUTO_DEBIT","CHEQUE","BANK_ADJUSTMENT","OTHER"];
export function detectPaymentChannel(description){
    const text=normalized(description);
    if(/\b(?:upi|upiab|upiar|upicr|upidr|upiref|upitxn|upip2p|upip2m)\b|^upi[ /-]/i.test(text))return "UPI";
    if(/\b(?:atm|nfs|cash|cdm|cwdr|atw|wdl)\b/i.test(text))return "ATM_CASH";
    if(/\b(?:ach|nach|ecs|achdr|achcr|nachdr|mandate|autopay)\b/i.test(text))return "AUTO_DEBIT";
    if(/\b(?:pos|ecom|ecommerce|card purchase|debit card|credit card)\b/i.test(text))return "CARD";
    if(/\b(?:neft|imps|rtgs|nft|tfr|trf|transfer|xfer|mbk|mmt)\b/i.test(text))return "BANK_TRANSFER";
    if(/\b(?:cheque|chq|clearing|clg)\b/i.test(text))return "CHEQUE";
    if(/\b(?:interest|intpd|intcr|bank charges|gst|tds|charges|reversal)\b/i.test(text))return "BANK_ADJUSTMENT";
    return "OTHER";
}
export function needsPurposeReview({type,category,classificationOrigin}){
    return classificationOrigin!=="USER"&&type==="unclassified"&&(!category||category==="General");
}
export const autoCategorizeTransaction=(description="",merchant="")=>classifyTransaction(description+" "+merchant).category;
