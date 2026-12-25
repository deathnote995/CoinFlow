import mongoose from "mongoose";

const schema=new mongoose.Schema({
    userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,immutable:true},
    merchant:{type:String,required:true,maxlength:150},
    direction:{type:String,enum:["DEBIT","CREDIT"],required:true},
    type:{type:String,enum:["expense","income","refund","unclassified"],required:true},
    category:{type:String,required:true,maxlength:100}
},{timestamps:true});
schema.index({userId:1,merchant:1,direction:1},{unique:true});
export default mongoose.model("TransactionClassificationRule",schema);
