package com.coinflow.companion;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import androidx.work.*;
import org.json.JSONObject;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class SyncWorker extends Worker {
    public SyncWorker(Context context,WorkerParameters parameters){super(context,parameters);}
    private static Constraints constraints(){return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();}
    static void start(Context c){
        WorkManager manager=WorkManager.getInstance(c);
        manager.enqueueUniquePeriodicWork("coinflow-sync-periodic",ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(SyncWorker.class,15,TimeUnit.MINUTES).setConstraints(constraints()).build());
        now(c);
    }
    static void now(Context c){
        WorkManager.getInstance(c).enqueueUniqueWork("coinflow-sync-now",ExistingWorkPolicy.KEEP,
            new OneTimeWorkRequest.Builder(SyncWorker.class).setConstraints(constraints()).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build());
    }
    static void cancel(Context c){
        WorkManager m=WorkManager.getInstance(c);m.cancelUniqueWork("coinflow-sync-now");m.cancelUniqueWork("coinflow-sync-periodic");
    }
    @Override public Result doWork(){
        SecureStore store=new SecureStore(getApplicationContext());
        SecureStore.Session session=null;
        try{
            if(!store.enabled())return Result.success();
            if(getApplicationContext().checkSelfPermission(Manifest.permission.RECEIVE_SMS)!=PackageManager.PERMISSION_GRANTED){
                store.enable(false);store.status("SMS permission removed. Capture paused.");return Result.success();
            }
            session=store.session();if(session==null)return Result.success();
            List<SecureStore.Entry> entries=store.entries(session);
            if(entries.isEmpty()){
                MobileApi.Response response=MobileApi.request(session.base,"/status",session.token,null);
                if(response.status==401||response.status==403){
                    store.pauseIfCurrent(session,"Session expired or revoked. Disconnect and pair again.");return Result.success();
                }
                if(!response.ok())return Result.retry();
            }
            Set<String> waitingAccounts=new HashSet<>();int sent=0,processed=0;boolean more=false;
            for(SecureStore.Entry entry:entries){
                if(isStopped()||!store.enabled()||!store.current(session))return Result.success();
                if(waitingAccounts.contains(entry.account()))continue;
                if(processed>=20){more=true;break;} processed++;
                MobileApi.Response response=MobileApi.request(session.base,"/events",session.token,entry.data);
                if(!store.current(session))return Result.success();
                if(response.status==401||response.status==403){
                    store.pauseIfCurrent(session,"Session expired or revoked. Disconnect and pair again; queued entries remain local until disconnect.");
                    return Result.success();
                }
                if(response.status==400||response.status==422){store.block(session,entry);continue;}
                if(response.status==409){
                    waitingAccounts.add(entry.account());continue; // retry after web review
                }
                if(!response.ok()){
                    store.statusIfCurrent(session,"Sync unavailable. Encrypted queue retained; retry scheduled.");return Result.retry();
                }
                String state=response.data.optString("status");
                if("NEEDS_ACCOUNT".equals(state)){waitingAccounts.add(entry.account());continue;}
                if(!Arrays.asList("ACCEPTED","DUPLICATE","NEEDS_REVIEW").contains(state)){
                    store.statusIfCurrent(session,"Unexpected server response. Queue retained.");return Result.retry();
                }
                JSONObject alert=response.data.optJSONObject("alert");
                if(alert!=null&&Notifications.allowed(getApplicationContext())&&Arrays.asList("LOW_AVAILABLE","LOW_LEDGER").contains(alert.optString("kind"))&&store.claimAlert(session,alert.optString("id")))
                    Notifications.lowBalance(getApplicationContext(),alert.optString("id"));
                store.complete(session,entry);sent++;
            }
            String message=(!waitingAccounts.isEmpty()?"Confirm detected accounts or resolve ledger conflicts on the web, then sync again. ":"")
                +(sent>0?"Synced "+sent+" notification(s). ":"")
                +(store.blocked()>0?"Some entries were rejected and retained locally. ":"")
                +(store.queued()==0?"Queue is up to date.":store.queued()+" queued.");
            store.statusIfCurrent(session,message);
            return more?Result.retry():Result.success();
        }catch(Exception e){
            if(session!=null){try{store.statusIfCurrent(session,"Sync interrupted. Encrypted queue retained.");}catch(Exception ignored){}}
            return Result.retry();
        }
    }
}
