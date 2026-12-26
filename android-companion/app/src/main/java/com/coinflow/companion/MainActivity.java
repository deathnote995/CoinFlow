package com.coinflow.companion;

import android.Manifest;
import android.app.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.JSONObject;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int BG=0xfff8f5f0, INK=0xff202320, MUTED=0xff656b67, ACCENT=0xffdf5509;
    private static final ExecutorService IO=Executors.newSingleThreadExecutor();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private SecureStore store;
    private TextView connection,queue,status;
    private EditText base,code;
    private Button pair,enable,pause,sync,disconnect,notify;
    private boolean busy=false;
    private final Runnable pulse=new Runnable(){@Override public void run(){refresh();handler.postDelayed(this,2000);}};
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView text(String s,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);
        if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        t.setLineSpacing(dp(3),1);return t;
    }
    private GradientDrawable rounded(int color,int radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;}
    private void add(LinearLayout parent,View v,int margin){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(margin);parent.addView(v,p);
    }
    private LinearLayout card(LinearLayout root){
        LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);v.setPadding(dp(18),dp(18),dp(18),dp(18));v.setBackground(rounded(Color.WHITE,18));add(root,v,14);return v;
    }
    private Button button(LinearLayout parent,String title,boolean primary,Runnable action){
        Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setTextColor(primary?Color.WHITE:INK);b.setTextSize(15);
        b.setMinHeight(dp(48));b.setBackground(rounded(primary?ACCENT:0xffecebe7,12));b.setOnClickListener(v->action.run());add(parent,b,9);return b;
    }
    private EditText field(LinearLayout parent,String placeholder){
        EditText e=new EditText(this);e.setTextColor(INK);e.setHintTextColor(MUTED);e.setSingleLine(true);
        e.setHint(placeholder);e.setTextSize(14);e.setPadding(dp(12),dp(12),dp(12),dp(12));e.setBackground(rounded(BG,10));
        e.setSaveEnabled(false);add(parent,e,7);return e;
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        store=new SecureStore(this);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(BG);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20),dp(24),dp(20),dp(30));
        scroll.addView(root);setContentView(scroll);
        // Edge-to-edge safe on Android 15.
        root.setOnApplyWindowInsetsListener((view,insets)->{
            if(Build.VERSION.SDK_INT>=30){
                android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                view.setPadding(dp(20)+safe.left,dp(24)+safe.top,dp(20)+safe.right,dp(30)+safe.bottom);
            }return insets;
        });
        add(root,text("CoinFlow",28,ACCENT,true),0);
        add(root,text("Mobile companion",22,INK,true),4);
        add(root,text("Sync eligible bank payment alerts with your CoinFlow ledger.",15,MUTED,false),4);
        LinearLayout overview=card(root);
        connection=text("Not connected",20,INK,true);add(overview,connection,0);
        queue=text("0 queued",18,ACCENT,true);add(overview,queue,8);
        status=text("",14,MUTED,false);add(overview,status,6);
        LinearLayout setup=card(root);
        add(setup,text("Connect your device",18,INK,true),0);
        add(setup,text("In the web app, open Mobile companion and create a one-time pairing code.",14,MUTED,false),5);
        add(setup,text("Server URL",13,INK,true),12);
        base=field(setup,"https://your-server/api/mobile");base.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
        if(BuildConfig.DEBUG)base.setText("http://127.0.0.1:3000/api/mobile");
        add(setup,text("Pairing code",13,INK,true),10);
        code=field(setup,"32-character code");code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        pair=button(setup,"Pair device",true,this::pair);
        LinearLayout capture=card(root);
        add(capture,text("SMS capture",18,INK,true),0);
        add(capture,text("With your permission, the companion receives new SMS including while the screen is closed. It checks only supported bank payment formats and sends bank, masked account digits, amount, direction, date, payment reference, sanitized counterparty and reported available balance to your paired server. Raw messages, OTPs and other unmatched messages are not saved or uploaded. Queued events are encrypted locally. No SMS inbox history is read.",14,MUTED,false),6);
        enable=button(capture,"Enable SMS capture",true,this::requestCapture);
        pause=button(capture,"Pause capture and sync",false,()->{store.enable(false);SyncWorker.cancel(this);store.status("Paused. Existing encrypted queue retained.");refresh();});
        sync=button(capture,"Sync now",false,()->{store.status("Sync requested. Waiting for network or worker.");SyncWorker.now(this);refresh();});
        notify=button(capture,"Enable balance notifications",false,this::requestNotifications);
        add(capture,text("After the first payment notification, confirm the detected account in the web app once. Then tap Sync now. Subsequent supported payments sync automatically.",13,MUTED,false),15);
        add(capture,text("Currently recognizes SBI and PNB UPI templates only. Unsupported messages are ignored.",13,MUTED,false),8);
        if(BuildConfig.DEBUG){
            LinearLayout test=card(root);
            add(test,text("Developer test",18,INK,true),0);
            add(test,text("Send synthetic SBI or PNB events through the real parser and sync path. Use a separate test CoinFlow user; these are not real payments.",13,MUTED,false),5);
            button(test,"Queue synthetic SBI debit",false,()->debugSample(false));
            button(test,"Queue synthetic PNB credit",false,()->debugSample(true));
        }
        disconnect=button(root,"Disconnect and clear local queue",false,this::askDisconnect);
        refresh();
    }
    @Override protected void onResume(){super.onResume();handler.post(pulse);}
    @Override protected void onPause(){handler.removeCallbacks(pulse);super.onPause();}
    private void refresh(){
        if(store==null)return;
        try{
            boolean paired=store.paired(),enabled=store.enabled();
            SecureStore.Session s=paired?store.session():null;
            connection.setText(paired?(enabled?"Capture active":"Paired · paused"):"Not connected");
            queue.setText(store.queued()+" queued · "+store.blocked()+" blocked");
            status.setText(store.status());
            if(paired&&s!=null&&!base.getText().toString().equals(s.base))base.setText(s.base);
            boolean permission=checkSelfPermission(Manifest.permission.RECEIVE_SMS)==PackageManager.PERMISSION_GRANTED;
            if(enabled&&!permission){store.enable(false);SyncWorker.cancel(this);connection.setText("Paired · permission needed");}
            base.setEnabled(!busy&&!paired);code.setEnabled(!busy&&!paired);pair.setEnabled(!busy&&!paired);
            enable.setEnabled(!busy&&paired&&(!enabled||!permission));pause.setEnabled(!busy&&paired&&enabled);
            sync.setEnabled(!busy&&paired&&enabled&&permission);disconnect.setEnabled(!busy&&paired);
            notify.setEnabled(!busy&&paired&&!Notifications.allowed(this));
        }catch(Exception e){
            status.setText("Encrypted data unavailable. Disconnect to clear local data and revoke the device on the web.");
            disconnect.setEnabled(!busy);pair.setEnabled(false);enable.setEnabled(false);sync.setEnabled(false);
        }
    }
    private void pair(){
        if(busy||store.paired())return;
        final String url,invite=code.getText().toString().trim().toLowerCase(Locale.ROOT);
        try{url=MobileApi.validateBase(base.getText().toString());}
        catch(Exception e){store.status(e.getMessage());refresh();return;}
        if(!invite.matches("[a-f0-9]{32}")){store.status("Enter the 32-character pairing code.");refresh();return;}
        code.setText("");busy=true;store.status("Connecting…");refresh();
        IO.execute(()->{
            try{
                MobileApi.Response response=MobileApi.request(url,"/pair",null,new JSONObject().put("code",invite));
                if(!response.ok()||!response.data.optString("token").matches("[a-f0-9]{64}"))
                    store.status("Pairing failed. Check server URL and generate a fresh code on the web.");
                else store.saveSession(url,response.data.getString("token"),response.data.optString("label","Android"));
            }catch(Exception e){store.status("Unable to pair. Check the server and USB setup, then request a fresh code.");}
            finally{runOnUiThread(()->{busy=false;refresh();});}
        });
    }
    private void requestCapture(){
        if(!store.paired())return;
        new AlertDialog.Builder(this).setTitle("Allow payment SMS capture?")
            .setMessage("CoinFlow will receive new SMS and process supported bank payment formats on this device. It sends only normalized payment fields to your paired server. You can pause or disconnect anytime.")
            .setNegativeButton("Not now",null).setPositiveButton("Enable",(d,w)->{
                if(checkSelfPermission(Manifest.permission.RECEIVE_SMS)==PackageManager.PERMISSION_GRANTED)activate();
                else requestPermissions(new String[]{Manifest.permission.RECEIVE_SMS},11);
            }).show();
    }
    private void activate(){
        try{if(!store.paired())return;store.enable(true);store.status("Capture active. Waiting for supported bank notifications.");SyncWorker.start(this);}
        catch(Exception e){store.status("Unable to activate capture.");}refresh();
    }
    private void requestNotifications(){
        if(Build.VERSION.SDK_INT>=33&&!Notifications.allowed(this))requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},12);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result){
        super.onRequestPermissionsResult(request,permissions,result);
        if(request==11){if(result.length>0&&result[0]==PackageManager.PERMISSION_GRANTED)activate();
            else {store.status("SMS permission not granted. Capture is off.");refresh();}}
        else if(request==12){store.status(Notifications.allowed(this)?"Balance notification permission enabled.":"Notification permission not granted.");refresh();}
    }
    private void debugSample(boolean pnb){
        if(!BuildConfig.DEBUG||!store.enabled()||!store.paired()){store.status("Pair a test account and enable capture first.");refresh();return;}
        new AlertDialog.Builder(this).setTitle("Synthetic payment — test user only")
            .setMessage("This creates an actual test ledger event for a fictitious masked account. Never run it against your personal CoinFlow account.")
            .setNegativeButton("Cancel",null).setPositiveButton("Queue sample",(d,w)->{
                SecureStore.Session original=store.session();
                IO.execute(()->{
                    try{
                        if(!store.current(original)||!store.enabled())return;
                        java.security.SecureRandom random=new java.security.SecureRandom();
                        StringBuilder ref=new StringBuilder();for(int i=0;i<12;i++)ref.append(random.nextInt(10));
                        java.time.ZonedDateTime time=java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Kolkata")).minusMinutes(2);
                        String body,sender;
                        if(pnb){
                            sender="AX-PNBSMS";
                            body="A/c X0002 credited for INR 2056.00 on "+time.format(java.time.format.DateTimeFormatter.ofPattern("dd-MM-uu HH:mm:ss",Locale.ENGLISH))
                                +" by Sample Person thru UPI.AvlBal INR 13399.77(UPI:"+ref+").-PNB";
                        }else{
                            sender="VM-SBIUPI";
                            body="Dear UPI user A/C X0001 debited by 200.00 on date "+time.format(java.time.format.DateTimeFormatter.ofPattern("dMMMuu",Locale.ENGLISH))
                                +" trf to DELHI METRO RAIL Refno "+ref+"-SBI";
                        }
                        SmsParser.Event event=SmsParser.parse(sender,body);
                        if(event!=null&&store.current(original)&&store.enqueue(event))SyncWorker.now(this);
                        else store.status("Synthetic sample was not queued.");
                    }catch(Exception e){store.status("Unable to queue synthetic sample.");}
                    runOnUiThread(this::refresh);
                });
            }).show();
    }
    private void askDisconnect(){
        new AlertDialog.Builder(this).setTitle("Disconnect this device?")
            .setMessage("Capture and sync stop, and unsent queued payments are erased from this phone. Already imported web transactions stay. If the server is unreachable, also revoke the device in the web app.")
            .setNegativeButton("Cancel",null).setPositiveButton("Disconnect",(d,w)->disconnect()).show();
    }
    private void disconnect(){
        if(busy)return;busy=true;store.enable(false);SyncWorker.cancel(this);refresh();
        IO.execute(()->{
            boolean revoked=false;
            try{SecureStore.Session session=store.session();if(session!=null){
                MobileApi.Response response=MobileApi.request(session.base,"/disconnect",session.token,new JSONObject());
                revoked=response.ok()||response.status==401;
            }}catch(Exception ignored){}
            try{store.clear();store.status(revoked?"Disconnected. Local queue erased.":"Local queue erased. Revoke this device on the web as well.");}
            finally{runOnUiThread(()->{busy=false;refresh();});}
        });
    }
}
