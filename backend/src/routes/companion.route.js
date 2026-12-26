import express from "express";
import {rateLimit} from "express-rate-limit";
import {protect} from "../middlewares/auth.middleware.js";
import {createPairing,claimPairing,lookupDevice,listCompanion,revokeDevice,resolveSmsAccount,ingestSms} from "../services/companion.service.js";
import {CompanionError} from "../utils/smsIngestion.util.js";
import logger from "../utils/logger.js";

const respond=fn=>async(req,res)=>{
    res.set("Cache-Control","no-store");
    try{return res.json({success:true,data:await fn(req)});}
    catch(error){
        if(error instanceof CompanionError)return res.status(error.status).json({success:false,message:error.message});
        logger.error("Companion operation failed: "+(error?.name??"Error"));
        return res.status(500).json({success:false,message:"Unable to complete companion operation. Try again."});
    }
};
const userRouter=express.Router();
userRouter.use(protect);
userRouter.get("/",respond(req=>listCompanion(req.user)));
userRouter.post("/pair",rateLimit({windowMs:60000,limit:10,standardHeaders:"draft-7",legacyHeaders:false}),respond(req=>createPairing(req.user._id,req.body?.label)));
userRouter.post("/devices/:id/revoke",respond(req=>revokeDevice(req.user._id,req.params.id)));
userRouter.post("/accounts/:id/resolve",respond(req=>resolveSmsAccount(req.user._id,req.params.id,req.body)));

export function nativeTransport(req,res,next){
    res.set("Cache-Control","no-store");
    // This router NEVER uses browser cookies. It must not weaken the CSRF guard
    // on existing /api routes. The debug-only HTTP path is loopback via USB.
    if(req.headers.origin||req.headers.cookie)return res.status(403).json({success:false,message:"Native companion requests only."});
    const loopback=["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
    if(!req.secure&&!(process.env.NODE_ENV!=="production"&&loopback))
        return res.status(403).json({success:false,message:"HTTPS required. For local development use USB adb reverse."});
    if(req.method==="POST"&&!req.is("application/json"))return res.status(415).json({success:false,message:"JSON required."});
    next();
}
export async function deviceAuth(req,res,next){
    try{
        const header=req.headers.authorization;
        if(typeof header!=="string"||!/^Bearer [a-f0-9]{64}$/.test(header))throw new CompanionError("Companion authentication required.",401);
        req.companion=await lookupDevice(header.slice(7));next();
    }catch(error){
        if(error instanceof CompanionError)return res.status(error.status).json({success:false,message:error.message});
        return res.status(503).json({success:false,message:"Companion authentication temporarily unavailable."});
    }
}
export const mobileRouter=express.Router();
mobileRouter.use(nativeTransport);
mobileRouter.post("/pair",rateLimit({windowMs:60000,limit:10,standardHeaders:"draft-7",legacyHeaders:false,skipSuccessfulRequests:true}),respond(req=>claimPairing(req.body?.code)));
mobileRouter.use(deviceAuth);
mobileRouter.get("/status",respond(()=>({paired:true})));
mobileRouter.post("/events",respond(req=>ingestSms(req.companion,req.body)));
mobileRouter.post("/disconnect",respond(req=>revokeDevice(req.companion.userId,String(req.companion.id))));
export default userRouter;
