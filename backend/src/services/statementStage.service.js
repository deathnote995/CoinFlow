import {randomUUID} from "node:crypto";
import {StatementUploadError} from "../utils/statementUpload.util.js";

// Preview data is ephemeral and user-bound. No raw file or document password.
// One process for the local MVP; re-upload after restart/expiry.
export function createStatementStage({now=Date.now,ttl=15*60_000,max=32}={}) {
    const entries=new Map();
    const sweep=()=>{for(const [id,entry] of entries) if(!entry.busy&&entry.expires<=now()) entries.delete(id);};
    return {
        create(userId,plan){
            sweep();
            for(const [id,entry] of entries) if(entry.owner===String(userId)&&!entry.busy&&!entry.receipt) entries.delete(id);
            if(entries.size>=max){for(const [id,entry] of entries) if(entry.receipt&&!entry.busy){entries.delete(id);break;}}
            if(entries.size>=max) throw new StatementUploadError("Too many statements awaiting confirmation. Try again shortly.",503);
            const id=randomUUID();
            entries.set(id,{owner:String(userId),plan,expires:now()+ttl,busy:false,receipt:null});
            return id;
        },
        acquire(userId,id){
            sweep();
            const entry=entries.get(id);
            if(!entry||entry.owner!==String(userId)) throw new StatementUploadError("Statement preview expired. Upload the file again.",404);
            if(entry.busy) throw new StatementUploadError("Import already running. Retry shortly.",409);
            entry.busy=true;
            return {
                entry,
                release(receipt){
                    if(receipt){entry.receipt=receipt;entry.plan=null;}
                    entry.busy=false;entry.expires=now()+ttl;
                }
            };
        },
        sweep
    };
}
export const statementStage=createStatementStage();
const timer=setInterval(()=>statementStage.sweep(),60_000);
timer.unref();
