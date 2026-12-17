package pw.nodeshift.messenger;

import android.app.Activity;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.ParcelUuid;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.*;

@SuppressWarnings("deprecation")
public final class Radio {
    static final int REQUEST = 671;
    private static final UUID FRAME = UUID.fromString("8239f5fc-965e-427f-a4c5-194f8061ce77");
    private static final UUID CCC = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private final Activity app;
    private final WebView web;
    private UUID room;
    private boolean hosting;
    private BluetoothLeScanner scanner;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothGattServer server;
    private BluetoothGatt client;
    private BluetoothDevice peer;
    private BluetoothGattCharacteristic frames;
    private int session;

    Radio(Activity app,WebView web) { this.app=app; this.web=web; }

    @JavascriptInterface public void command(String cmd,String value) {
        app.runOnUiThread(() -> {
            if ("stop".equals(cmd)) { close(); return; }
            if ("send".equals(cmd)) {
                if ((value.length()==28||value.length()==120)) transmit(Base64.decode(value,Base64.NO_WRAP));
                return;
            }
            if (!value.matches("[0-9]{6}")) return;
            close();
            room=UUID.fromString("ac"+value+"-33fb-45fc-9fc9-321da7a69d54");
            hosting="host".equals(cmd);
            String[] needs=Build.VERSION.SDK_INT>=31 ? new String[]{
                "android.permission.BLUETOOTH_CONNECT",
                hosting?"android.permission.BLUETOOTH_ADVERTISE":"android.permission.BLUETOOTH_SCAN"
            } : new String[]{"android.permission.ACCESS_FINE_LOCATION"};
            for(String p:needs) if(app.checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED) {
                app.requestPermissions(needs,REQUEST);return;
            }
            start();
        });
    }
    void permissions(int[] grants) {
        if(room==null)return;
        if(grants.length==0){ event("error","");return; }
        for(int grant:grants)if(grant!=PackageManager.PERMISSION_GRANTED){event("error","");return;}
        start();
    }
    private void event(String name,String data) {
        web.evaluateJavascript("window.onRadio('"+name+"','"+data+"')",null);
    }
    private void dispatch(int tag,Runnable task) {
        app.runOnUiThread(()->{
            if(session!=tag||room==null)return;
            try{task.run();}catch(RuntimeException e){event("error","");}
        });
    }
    private void start() {
        int tag=session;
        dispatch(tag,()->{
            BluetoothManager manager=app.getSystemService(BluetoothManager.class);
            BluetoothAdapter adapter=manager.getAdapter();
            if(adapter==null||!adapter.isEnabled()){event("error","");return;}
            if(hosting)host(manager,adapter,tag);
            else scan(adapter,tag);
        });
    }
    private AdvertiseCallback advertising;
    private ScanCallback scanning;
    private void host(BluetoothManager manager,BluetoothAdapter adapter,int tag) {
        advertiser=adapter.getBluetoothLeAdvertiser();
        if(advertiser==null){event("error","");return;}
        advertising=new AdvertiseCallback(){
            @Override public void onStartFailure(int code){dispatch(tag,()->event("error",""));}
        };
        server=manager.openGattServer(app,new BluetoothGattServerCallback(){
            @Override public void onServiceAdded(int status,BluetoothGattService service){
                dispatch(tag,()->{
                    if(status!=0){event("error","");return;}
                    advertiser.startAdvertising(new AdvertiseSettings.Builder().setConnectable(true)
                        .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY).build(),
                        new AdvertiseData.Builder().addServiceUuid(new ParcelUuid(room)).build(),advertising);
                });
            }
            @Override public void onDescriptorWriteRequest(BluetoothDevice d,int id,BluetoothGattDescriptor desc,
                    boolean prepared,boolean reply,int offset,byte[] value) {
                dispatch(tag,()->{
                    boolean ok=CCC.equals(desc.getUuid())&&!prepared&&offset==0&&(peer==null||peer.equals(d))
                        &&Arrays.equals(value,BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    if(reply)server.sendResponse(d,id,ok?0:BluetoothGatt.GATT_FAILURE,0,null);
                    if(ok&&peer==null){peer=d;advertiser.stopAdvertising(advertising);event("ready","");}
                });
            }
            @Override public void onCharacteristicWriteRequest(BluetoothDevice d,int id,BluetoothGattCharacteristic c,
                    boolean prepared,boolean reply,int offset,byte[] value){
                dispatch(tag,()->{
                    if(reply)server.sendResponse(d,id,0,0,null);
                    if(d.equals(peer)&&FRAME.equals(c.getUuid())&&!prepared&&offset==0)packet(value);
                });
            }
            @Override public void onConnectionStateChange(BluetoothDevice d,int status,int state){
                if(state==BluetoothProfile.STATE_DISCONNECTED)dispatch(tag,()->{if(d.equals(peer))event("error","");});
            }
        });
        BluetoothGattService service=new BluetoothGattService(room,BluetoothGattService.SERVICE_TYPE_PRIMARY);
        frames=new BluetoothGattCharacteristic(FRAME,BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE|
            BluetoothGattCharacteristic.PROPERTY_NOTIFY,BluetoothGattCharacteristic.PERMISSION_WRITE);
        frames.addDescriptor(new BluetoothGattDescriptor(CCC,BluetoothGattDescriptor.PERMISSION_WRITE|BluetoothGattDescriptor.PERMISSION_READ));
        service.addCharacteristic(frames);
        if(server==null||!server.addService(service))event("error","");
    }
    private void scan(BluetoothAdapter adapter,int tag){
        scanner=adapter.getBluetoothLeScanner();
        scanning=new ScanCallback(){
            @Override public void onScanFailed(int code){dispatch(tag,()->event("error",""));}
            @Override public void onScanResult(int type,ScanResult result){
                dispatch(tag,()->{
                    if(client!=null)return;
                    scanner.stopScan(scanning);
                    client=result.getDevice().connectGatt(app,false,callbacks(tag),BluetoothDevice.TRANSPORT_LE);
                    if(client==null)event("error","");
                });
            }
        };
        scanner.startScan(Collections.singletonList(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(room)).build()),
            new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),scanning);
    }
    private BluetoothGattCallback callbacks(int tag){
        return new BluetoothGattCallback(){
            @Override public void onConnectionStateChange(BluetoothGatt g,int status,int state){
                dispatch(tag,()->{
                    if(status!=0||state==BluetoothProfile.STATE_DISCONNECTED)event("error","");
                    else if(state==BluetoothProfile.STATE_CONNECTED&&!g.requestMtu(185)&&!g.discoverServices())event("error","");
                });
            }
            @Override public void onMtuChanged(BluetoothGatt g,int mtu,int status){dispatch(tag,()->{if(frames==null&&!g.discoverServices())event("error","");});}
            @Override public void onServicesDiscovered(BluetoothGatt g,int status){
                dispatch(tag,()->{
                    BluetoothGattService service=g.getService(room);
                    frames=service==null?null:service.getCharacteristic(FRAME);
                    if(status!=0||frames==null||!g.setCharacteristicNotification(frames,true)){event("error","");return;}
                    BluetoothGattDescriptor desc=frames.getDescriptor(CCC);
                    if(desc==null||!desc.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)||!g.writeDescriptor(desc))event("error","");
                });
            }
            @Override public void onDescriptorWrite(BluetoothGatt g,BluetoothGattDescriptor d,int status){
                dispatch(tag,()->{
                    if(status==0)g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
                    event(status==0?"ready":"error","");
                });
            }
            @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){
                byte[] bytes=c.getValue();
                dispatch(tag,()->packet(bytes));
            }
        };
    }
    private void packet(byte[] value){
        if(value!=null&&(value.length==20||value.length==89))event("data",Base64.encodeToString(value,Base64.NO_WRAP));
    }
    private void transmit(byte[] value){
        if(frames==null||(value.length!=20&&value.length!=89))return;
        dispatch(session,()->{
            frames.setValue(value);
            if(peer!=null)server.notifyCharacteristicChanged(peer,frames,false);
            else if(client!=null){
                frames.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
                client.writeCharacteristic(frames);
            }
        });
    }
    void close(){
        session++;room=null;
        try{
            if(advertiser!=null&&advertising!=null)advertiser.stopAdvertising(advertising);
            if(scanner!=null&&scanning!=null)scanner.stopScan(scanning);
            if(client!=null){client.disconnect();client.close();}
            if(server!=null)server.close();
        }catch(SecurityException ignored){}
        scanner=null;advertiser=null;server=null;client=null;peer=null;frames=null;
    }
}

