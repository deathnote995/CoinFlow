package com.coinflow.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Tokens and normalized queued events are encrypted with an app-private Keystore key. */
final class SecureStore {
    private static final String ALIAS="coinflow-companion-v1";
    private static final int MAX_QUEUE=1000;
    private static final Object LOCK=new Object();
    private final SharedPreferences prefs;
    SecureStore(Context context){prefs=context.getApplicationContext().getSharedPreferences("companion",Context.MODE_PRIVATE);}
    private static SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias(ALIAS)){
            KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
            generator.generateKey();
        }
        return (SecretKey)ks.getKey(ALIAS,null);
    }
    private static String encrypt(String plaintext,String name) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
        c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(c.doFinal(plaintext.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
    }
    private static String decrypt(String encoded,String name) throws Exception {
        String[] parts=encoded.split(":",2);Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        c.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(c.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }
    private static void commit(SharedPreferences.Editor e){if(!e.commit())throw new IllegalStateException("Local storage unavailable");}
    static final class Session {
        final String base,token,label;
        Session(String base,String token,String label){this.base=base;this.token=token;this.label=label;}
    }
    Session session() {
        synchronized(LOCK){
            String value=prefs.getString("session",null);
            if(value==null)return null;
            try {JSONObject j=new JSONObject(decrypt(value,"session"));return new Session(j.getString("base"),j.getString("token"),j.getString("label"));}
            catch(Exception e){throw new IllegalStateException("Encrypted session unavailable");}
        }
    }
    boolean paired(){return prefs.contains("session");}
    boolean enabled(){return prefs.getBoolean("enabled",false);}
    void enable(boolean enabled){synchronized(LOCK){if(enabled&&!paired())throw new IllegalStateException("Pair first");commit(prefs.edit().putBoolean("enabled",enabled));}}
    boolean current(Session s){synchronized(LOCK){Session current=session();return current!=null&&current.token.equals(s.token)&&current.base.equals(s.base);}}
    void saveSession(String base,String token,String label) throws Exception {
        synchronized(LOCK){
            if(paired())throw new IllegalStateException("Disconnect first");
            JSONObject json=new JSONObject().put("base",base).put("token",token).put("label",label);
            commit(prefs.edit().putString("session",encrypt(json.toString(),"session")).putBoolean("enabled",false).putString("status","Paired. Enable SMS capture when ready."));
        }
    }
    void clear(){synchronized(LOCK){commit(prefs.edit().clear());}}
    void clearIfCurrent(Session session){synchronized(LOCK){if(current(session))clear();}}
    void status(String message){synchronized(LOCK){commit(prefs.edit().putString("status",message));}}
    void statusIfCurrent(Session session,String message){synchronized(LOCK){if(current(session))status(message);}}
    String status(){return prefs.getString("status","Not connected.");}
    int queued(){int count=0;for(String k:prefs.getAll().keySet())if(k.startsWith("event_"))count++;return count;}
    int blocked(){int count=0;for(String k:prefs.getAll().keySet())if(k.startsWith("blocked_"))count++;return count;}
    boolean enqueue(SmsParser.Event event) throws Exception {
        synchronized(LOCK){
            if(!enabled()||session()==null)return false;
            String id=event.key(),name="event_"+id;
            if(prefs.contains(name)||prefs.contains("blocked_"+id))return false;
            if(queued()+blocked()>=MAX_QUEUE){status("Queue full. Sync transactions or resolve pending accounts before more SMS arrive.");return false;}
            JSONObject j=new JSONObject().put("bank",event.bank).put("last4",event.last4).put("direction",event.direction)
                .put("amountPaise",event.amountPaise).put("date",event.date).put("datePrecision",event.datePrecision)
                .put("referenceId",event.referenceId).put("counterparty",event.counterparty);
            if(event.availableBalancePaise!=null)j.put("availableBalancePaise",event.availableBalancePaise);
            commit(prefs.edit().putString(name,encrypt(j.toString(),name)).putString("status","Payment queued for sync."));
            return true;
        }
    }
    static final class Entry {
        final String name;final JSONObject data;
        Entry(String name,JSONObject data){this.name=name;this.data=data;}
        String account(){return data.optString("bank")+":"+data.optString("last4");}
    }
    List<Entry> entries(Session s) throws Exception {
        synchronized(LOCK){
            List<Entry> result=new ArrayList<>();
            if(!enabled()||!current(s))return result;
            for(Map.Entry<String,?> entry:prefs.getAll().entrySet()){
                if(!entry.getKey().startsWith("event_"))continue;
                String json=decrypt((String)entry.getValue(),entry.getKey());
                result.add(new Entry(entry.getKey(),new JSONObject(json)));
            }
            result.sort(Comparator.comparing(e->e.data.optString("date")));
            return result;
        }
    }
    void complete(Session s,Entry e){synchronized(LOCK){if(current(s))commit(prefs.edit().remove(e.name));}}
    void block(Session s,Entry e) throws Exception {
        synchronized(LOCK){
            if(!current(s)||!prefs.contains(e.name))return;
            String name="blocked_"+e.name.substring(6);
            commit(prefs.edit().putString(name,encrypt(e.data.toString(),name)).remove(e.name));
        }
    }
    // A retry after a lost HTTP response may contain the same alert receipt.
    // Remember alert IDs even after the OS notification was dismissed.
    boolean claimAlert(Session s,String id){
        synchronized(LOCK){
            if(!id.matches("[a-f0-9]{64}")||!enabled()||!current(s))return false;
            String key="notified_"+id;
            if(prefs.contains(key))return false;
            long now=System.currentTimeMillis();
            SharedPreferences.Editor edit=prefs.edit().putLong(key,now);
            for(Map.Entry<String,?> entry:prefs.getAll().entrySet())
                if(entry.getKey().startsWith("notified_")&&entry.getValue() instanceof Long&&
                    (Long)entry.getValue()<now-366L*86400000L)edit.remove(entry.getKey());
            commit(edit);return true;
        }
    }
    void pauseIfCurrent(Session s,String message){synchronized(LOCK){if(current(s)){enable(false);status(message);}}}
}
