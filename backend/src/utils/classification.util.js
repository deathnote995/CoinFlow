import { classifyTransaction, CLASSIFIER_VERSION, detectPaymentChannel } from "../services/categorisation.service.js";
export function validateClassification(input,direction) {
    if(!input||typeof input!=="object"||Array.isArray(input)||
        !["expense","income","refund","unclassified"].includes(input.type)||
        input.type==="expense"&&direction!=="DEBIT"||
        ["income","refund"].includes(input.type)&&direction!=="CREDIT"||
        !["DEBIT","CREDIT"].includes(direction)||
        typeof input.category!=="string"||!input.category.trim()||input.category.trim().length>100||
        /[\x00-\x1f\x7f]/.test(input.category))return null;
    return {type:input.type,category:input.category.trim()};
}
export function withMerchantRule(description,direction,rules=[]) {
    const classified={...classifyTransaction(description,direction),paymentChannel:detectPaymentChannel(description)};
    const rule=classified.merchant&&rules.find(r=>r.merchant===classified.merchant&&r.direction===direction);
    if(rule){
        const valid=validateClassification(rule,direction);
        if(valid)return {...classified,...valid,classificationOrigin:"RULE",classificationVersion:CLASSIFIER_VERSION};
    }
    return {...classified,classificationOrigin:"AUTO",classificationVersion:CLASSIFIER_VERSION};
}
