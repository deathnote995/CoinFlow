package com.coinflow.companion;

import android.Manifest;
import android.content.*;
import android.content.pm.PackageManager;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import java.util.concurrent.*;

public final class SmsReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR=Executors.newSingleThreadExecutor();
    @Override public void onReceive(Context context,Intent intent){
        if(!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()))return;
        Context app=context.getApplicationContext();
        SecureStore store=new SecureStore(app);
        if(!store.enabled()||app.checkSelfPermission(Manifest.permission.RECEIVE_SMS)!=PackageManager.PERMISSION_GRANTED)return;
        PendingResult pending=goAsync();
        EXECUTOR.execute(()->{
            try{
                SmsMessage[] messages=Telephony.Sms.Intents.getMessagesFromIntent(intent);
                if(messages==null||messages.length==0)return;
                String sender=messages[0].getOriginatingAddress();
                if(sender==null)return;
                StringBuilder body=new StringBuilder();
                for(SmsMessage m:messages){
                    if(m==null||!sender.equals(m.getOriginatingAddress())||m.getMessageBody()==null)return;
                    body.append(m.getMessageBody());if(body.length()>1800)return;
                }
                SmsParser.Event event=SmsParser.parse(sender,body.toString());
                if(event!=null&&store.enqueue(event))SyncWorker.now(app);
            }catch(Exception ignored){
                try{store.status("Capture interrupted. Check local storage and pairing.");}catch(Exception e){}
            }finally{pending.finish();}
        });
    }
}
