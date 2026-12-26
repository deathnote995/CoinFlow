import mongoose from "mongoose";
const schema=new mongoose.Schema({
    userId:{type:mongoose.Schema.Types.ObjectId,required:true,immutable:true,ref:"User"},
    label:{type:String,required:true,maxlength:60},
    status:{type:String,enum:["PENDING","ACTIVE","REVOKED"],required:true},
    sessionVersion:{type:Number,required:true},
    pairDigest:{type:String,select:false},
    pairExpiresAt:Date,
    tokenDigest:{type:String,select:false},
    tokenExpiresAt:Date,
    lastSeenAt:Date,
    revokedAt:Date
},{timestamps:true});
schema.index({pairDigest:1},{unique:true,partialFilterExpression:{pairDigest:{$type:"string"}}});
schema.index({tokenDigest:1},{unique:true,partialFilterExpression:{tokenDigest:{$type:"string"}}});
schema.index({userId:1,status:1});
// Expired unclaimed invitations can be removed. Active devices unset this field.
schema.index({pairExpiresAt:1},{expireAfterSeconds:0});
export default mongoose.model("CompanionDevice",schema);
