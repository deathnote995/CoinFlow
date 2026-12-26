import mongoose from "mongoose";
const schema=new mongoose.Schema({
    userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,immutable:true},
    walletId:{type:mongoose.Schema.Types.ObjectId,ref:"Wallet",required:true,immutable:true},
    eventKey:{type:String,required:true,immutable:true,match:/^[a-f0-9]{64}$/},
    transactionId:{type:mongoose.Schema.Types.ObjectId,ref:"Transaction",required:true},
    status:{type:String,enum:["ACCEPTED","NEEDS_REVIEW","DUPLICATE"],required:true},
    alertDeviceId:{type:mongoose.Schema.Types.ObjectId,ref:"CompanionDevice",default:null},
    alert:{type:String,enum:["LOW_LEDGER","LOW_AVAILABLE"],default:null}
},{timestamps:true});
schema.index({userId:1,walletId:1,eventKey:1},{unique:true});
export default mongoose.model("SmsReceipt",schema);
