import mongoose from "mongoose";
const schema=new mongoose.Schema({
    userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,immutable:true},
    deviceId:{type:mongoose.Schema.Types.ObjectId,ref:"CompanionDevice",required:true,immutable:true},
    bank:{type:String,enum:["SBI","PNB"],required:true,immutable:true},
    last4:{type:String,match:/^\d{4}$/,required:true,immutable:true},
    status:{type:String,enum:["PENDING","LINKED"],default:"PENDING",required:true},
    walletId:{type:mongoose.Schema.Types.ObjectId,ref:"Wallet",default:null}
},{timestamps:true});
schema.index({userId:1,deviceId:1,bank:1,last4:1},{unique:true});
schema.index({userId:1,status:1});
export default mongoose.model("CompanionAccount",schema);
