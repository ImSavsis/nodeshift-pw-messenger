package pw.nodeshift.messenger;

import android.app.Activity;
import android.net.nsd.*;
import android.webkit.*;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;

@SuppressWarnings("deprecation")
public final class LocalLink {
    private static final String TYPE="_nsmsg._tcp.";
    private static final int LIMIT=1050000;
    private final Activity app;
    private final WebView web;
    private final NsdManager nsd;
    private final ExecutorService writer=Executors.newSingleThreadExecutor();
    private NsdManager.RegistrationListener registration;
    private NsdManager.DiscoveryListener discovery;
    private volatile long generation;
    private volatile ServerSocket listener;
    private volatile Socket socket;
    LocalLink(Activity a,WebView w){app=a;web=w;nsd=a.getSystemService(NsdManager.class);}
    private void emit(long g,String type,String value){
        app.runOnUiThread(()->{
            if(g==generation)web.evaluateJavascript("window.onLAN('"+type+"',"+JSONObject.quote(value)+")",null);
        });
    }
    @JavascriptInterface public void command(String cmd,String v){
        app.runOnUiThread(()->{
            if(cmd.equals("send")){
                Socket s=socket;long g=generation;
                if(s!=null&&v.length()<=LIMIT)writer.execute(()->{
                    try{s.getOutputStream().write((v+"\n").getBytes("US-ASCII"));}catch(Exception e){emit(g,"error","");}
                });
                return;
            }
            stop();
            if(!v.matches("[0-9]{6}"))return;
            long g=generation;
            if(cmd.equals("host"))new Thread(()->host(g,"nsmsg-"+v)).start();
            else if(cmd.equals("join"))browse(g,"nsmsg-"+v);
        });
    }
    void stop(){
        generation++;
        try{if(registration!=null)nsd.unregisterService(registration);}catch(Exception ignored){}
        try{if(discovery!=null)nsd.stopServiceDiscovery(discovery);}catch(Exception ignored){}
        try{if(listener!=null)listener.close();}catch(Exception ignored){}
        try{if(socket!=null)socket.close();}catch(Exception ignored){}
        registration=null;discovery=null;listener=null;socket=null;
    }
    private void host(long g,String name){
        try(ServerSocket server=new ServerSocket(0)){
            listener=server;
            if(g!=generation)return;
            app.runOnUiThread(()->{
                if(g!=generation)return;
                NsdServiceInfo info=new NsdServiceInfo();
                info.setServiceType(TYPE);info.setServiceName(name);info.setPort(server.getLocalPort());
                registration=new NsdManager.RegistrationListener(){
                    public void onServiceRegistered(NsdServiceInfo i){}
                    public void onServiceUnregistered(NsdServiceInfo i){}
                    public void onRegistrationFailed(NsdServiceInfo i,int e){emit(g,"error","");}
                    public void onUnregistrationFailed(NsdServiceInfo i,int e){}
                };
                try{nsd.registerService(info,NsdManager.PROTOCOL_DNS_SD,registration);}catch(Exception e){emit(g,"error","");}
            });
            Socket peer=server.accept();server.close();read(g,peer);
        }catch(Exception e){emit(g,"error","");}
    }
    private void browse(long g,String name){
        discovery=new NsdManager.DiscoveryListener(){
            boolean found;
            public void onDiscoveryStarted(String t){}
            public void onDiscoveryStopped(String t){}
            public void onStartDiscoveryFailed(String t,int e){emit(g,"error","");}
            public void onStopDiscoveryFailed(String t,int e){}
            public void onServiceLost(NsdServiceInfo i){}
            public void onServiceFound(NsdServiceInfo i){
                if(found||!name.equals(i.getServiceName())||g!=generation)return;
                found=true;
                nsd.resolveService(i,new NsdManager.ResolveListener(){
                    public void onResolveFailed(NsdServiceInfo info,int e){emit(g,"error","");}
                    public void onServiceResolved(NsdServiceInfo info){
                        new Thread(()->{
                            try(Socket s=new Socket()){
                                s.connect(new InetSocketAddress(info.getHost(),info.getPort()),10000);
                                read(g,s);
                            }catch(Exception e){emit(g,"error","");}
                        }).start();
                    }
                });
            }
        };
        try{nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,discovery);}catch(Exception e){emit(g,"error","");}
    }
    private void read(long g,Socket s)throws IOException{
        try(Socket peer=s){
            if(g!=generation)return;
            socket=peer;peer.setTcpNoDelay(true);
            emit(g,"ready","");
            BufferedInputStream in=new BufferedInputStream(peer.getInputStream());
            ByteArrayOutputStream buf=new ByteArrayOutputStream();
            for(int b;g==generation&&(b=in.read())!=-1;){
                if(b==10){emit(g,"data",buf.toString("US-ASCII"));buf.reset();}
                else if(buf.size()<LIMIT)buf.write(b);
                else break;
            }
        }finally{emit(g,"error","");}
    }
}
