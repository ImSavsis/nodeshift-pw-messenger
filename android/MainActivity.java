package pw.nodeshift.messenger;

import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final String ORIGIN="https://appassets.androidplatform.net";
    private static final int CAPTURE=110, PICK=111;
    private WebView web;
    private Radio radio;
    private LocalLink lan;
    private PermissionRequest pending;
    private ValueCallback<Uri[]> picker;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        web=new WebView(this);
        web.setBackgroundColor(0xff131416);
        web.setOnApplyWindowInsetsListener((v,insets)->{
            if(android.os.Build.VERSION.SDK_INT>=35){
                android.graphics.Insets pad=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime()|WindowInsets.Type.displayCutout());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
            }
            return insets;
        });
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){ return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                if(r.getUrl().toString().startsWith("https://i.savsis.xyz/messenger/"))return null;
                if((ORIGIN+"/").equals(r.getUrl().toString())){
                    try{return new WebResourceResponse("text/html","UTF-8",getAssets().open("nodeshift.pw.html"));}
                    catch(Exception ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> result,FileChooserParams params){
                if(picker!=null)picker.onReceiveValue(null);
                picker=result;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                try{startActivityForResult(i,PICK);}catch(Exception e){picker=null;return false;}
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest r){
                if(pending!=null||!(ORIGIN+"/").equals(r.getOrigin().toString())&&!ORIGIN.equals(r.getOrigin().toString())){r.deny();return;}
                ArrayList<String> needs=new ArrayList<>();
                for(String resource:r.getResources()){
                    if(resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)){
                        if(checkSelfPermission("android.permission.CAMERA")!=PackageManager.PERMISSION_GRANTED)needs.add("android.permission.CAMERA");
                    }else if(resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)){
                        if(checkSelfPermission("android.permission.RECORD_AUDIO")!=PackageManager.PERMISSION_GRANTED)needs.add("android.permission.RECORD_AUDIO");
                    }else{r.deny();return;}
                }
                if(needs.isEmpty()){r.grant(r.getResources());return;}
                pending=r;
                requestPermissions(needs.toArray(new String[0]),CAPTURE);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r){if(pending==r)pending=null;}
        });
        radio=new Radio(this,web);
        lan=new LocalLink(this,web);
        web.addJavascriptInterface(new Bridge(),"Native");
        web.addJavascriptInterface(radio,"Radio");
        web.addJavascriptInterface(lan,"LocalLink");
        setContentView(web);
        web.loadUrl(ORIGIN+"/");
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        if(code==Radio.REQUEST)radio.permissions(grants);
        if(code==CAPTURE&&pending!=null){
            PermissionRequest r=pending;pending=null;
            boolean ok=grants.length>0;
            for(int grant:grants)ok&=grant==PackageManager.PERMISSION_GRANTED;
            if(ok)r.grant(r.getResources());else r.deny();
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==PICK&&picker!=null){
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));picker=null;
        }
    }
    public final class Bridge {
        @JavascriptInterface public void open(String url){
            if(!url.matches("https://i[.]savsis[.]xyz/messenger/oauth/open[?]state=[a-f0-9]{48}")&&!url.equals("https://nodeshift.space/"))return;
            runOnUiThread(()->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(Exception ignored){}
            });
        }
        @JavascriptInterface public void notifications(){
            if(android.os.Build.VERSION.SDK_INT>=33)runOnUiThread(()->requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},140));
        }
        @JavascriptInterface public void notice(String event){
            boolean call=event.equals("call");
            if(!call&&web.hasWindowFocus())return;
            if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED)return;
            String channel=call?"calls":"messages";
            NotificationManager m=getSystemService(NotificationManager.class);
            m.createNotificationChannel(new NotificationChannel(channel,call?"Звонки":"Сообщения",NotificationManager.IMPORTANCE_HIGH));
            PendingIntent open=PendingIntent.getActivity(MainActivity.this,0,new Intent(MainActivity.this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n=new Notification.Builder(MainActivity.this,channel)
                .setContentTitle("nodeshift.pw").setContentText(call?"Входящий вызов":"Новое сообщение")
                .setSmallIcon(call?android.R.drawable.sym_call_incoming:android.R.drawable.ic_dialog_email)
                .setCategory(call?Notification.CATEGORY_CALL:Notification.CATEGORY_MESSAGE)
                .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(call?45000:3600000).build();
            m.notify(call?20:21,n);
        }
    }
    @Override public void onBackPressed(){web.evaluateJavascript("window.backAction?.()",null);}
    @Override protected void onDestroy(){
        radio.close();lan.stop();web.destroy();super.onDestroy();
    }
}
