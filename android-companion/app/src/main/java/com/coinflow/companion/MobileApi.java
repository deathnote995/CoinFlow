package com.coinflow.companion;

import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

final class MobileApi {
    private MobileApi(){}
    static String validateBase(String raw) {
        try{
            URI u=new URI(raw.trim().replaceAll("/+$",""));
            boolean https="https".equalsIgnoreCase(u.getScheme());
            boolean debug=BuildConfig.DEBUG&&"http".equalsIgnoreCase(u.getScheme())&&"127.0.0.1".equals(u.getHost());
            if((!https&&!debug)||u.getHost()==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||
                !"/api/mobile".equals(u.getPath())||!"/api/mobile".equals(u.getRawPath())||u.getPort()==0||u.getPort()>65535)
                throw new IllegalArgumentException();
            return u.toASCIIString();
        }catch(Exception e){throw new IllegalArgumentException("Use an HTTPS URL ending in /api/mobile, or the debug USB loopback URL.");}
    }
    static final class Response {
        final int status;final JSONObject data;
        Response(int status,JSONObject data){this.status=status;this.data=data;}
        boolean ok(){return status>=200&&status<300&&data!=null;}
    }
    static Response request(String base,String path,String token,JSONObject body) throws Exception {
        URL url=new URL(validateBase(base)+path);
        HttpURLConnection c=(HttpURLConnection)url.openConnection();
        try{
            c.setConnectTimeout(10000);c.setReadTimeout(15000);
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);
            c.setRequestProperty("Accept","application/json");
            if(token!=null)c.setRequestProperty("Authorization","Bearer "+token);
            c.setRequestMethod(body==null?"GET":"POST");
            if(body!=null){
                byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");c.setFixedLengthStreamingMode(bytes.length);
                try(OutputStream stream=c.getOutputStream()){stream.write(bytes);}
            }
            int status=c.getResponseCode();
            InputStream stream=status>=400?c.getErrorStream():c.getInputStream();
            if(stream==null)return new Response(status,null);
            try(InputStream in=stream;ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){if(out.size()+n>65536)throw new IOException("Response too large");out.write(buf,0,n);}
                if(status<200||status>=300)return new Response(status,null);
                JSONObject json=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
                return new Response(status,json.optBoolean("success")?json.optJSONObject("data"):null);
            }
        }finally{c.disconnect();}
    }
}
