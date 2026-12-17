package pw.nodeshift.messenger;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String ACT_ACCEPT = "pw.nodeshift.messenger.ACCEPT_CALL";
    private static final String ACT_DECLINE = "pw.nodeshift.messenger.DECLINE_CALL";
    private static final String ACT_OPEN_CHAT = "pw.nodeshift.messenger.OPEN_CHAT";
    private static final int CAPTURE = 110, PICK = 111, CALL_ID = 20;
    private FrameLayout root;
    private WebView web;
    private Radio radio;
    private LocalLink lan;
    private PermissionRequest pending;
    private ValueCallback<Uri[]> picker;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private boolean webReady = false;
    private String pendingJs = null;

    @Override @SuppressWarnings("deprecation")
    public void onCreate(Bundle state) {
        super.onCreate(state);
        Window win = getWindow();
        win.setStatusBarColor(0xff131416);
        win.setNavigationBarColor(0xff131416);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        createChannels();

        root = new FrameLayout(this);
        root.setBackgroundColor(0xff131416);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets pad = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout()
                );
                v.setPadding(pad.left, pad.top, pad.right, pad.bottom);
            } else {
                v.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom()
                );
            }
            return insets;
        });

        web = new WebView(this);
        web.setBackgroundColor(0xff131416);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith("https://i.savsis.xyz/messenger/")) return null;
                if ((ORIGIN + "/").equals(r.getUrl().toString())) {
                    try { return new WebResourceResponse("text/html", "UTF-8", getAssets().open("nodeshift.pw.html")); }
                    catch (Exception ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }
            @Override public void onPageFinished(WebView w, String url) {
                webReady = true;
                if (pendingJs != null) {
                    String js = pendingJs;
                    pendingJs = null;
                    w.evaluateJavascript(js, null);
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> result, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = result;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                try { startActivityForResult(i, PICK); } catch (Exception e) { picker = null; return false; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest r) {
                try {
                    if (pending != null || r.getOrigin() == null || !(ORIGIN + "/").equals(r.getOrigin().toString()) && !ORIGIN.equals(r.getOrigin().toString())) {
                        r.deny();
                        return;
                    }
                    ArrayList<String> needs = new ArrayList<>();
                    for (String resource : r.getResources()) {
                        if (resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                            if (checkSelfPermission("android.permission.CAMERA") != PackageManager.PERMISSION_GRANTED) needs.add("android.permission.CAMERA");
                        } else if (resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                            if (checkSelfPermission("android.permission.RECORD_AUDIO") != PackageManager.PERMISSION_GRANTED) needs.add("android.permission.RECORD_AUDIO");
                        } else {
                            r.deny();
                            return;
                        }
                    }
                    if (needs.isEmpty()) { r.grant(r.getResources()); return; }
                    pending = r;
                    requestPermissions(needs.toArray(new String[0]), CAPTURE);
                } catch (Throwable ignored) {
                    try { r.deny(); } catch (Throwable ignored2) {}
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r) {
                try { if (pending == r) pending = null; } catch (Throwable ignored) {}
            }
        });

        radio = new Radio(this, web);
        lan = new LocalLink(this, web);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.addJavascriptInterface(radio, "Radio");
        web.addJavascriptInterface(lan, "LocalLink");

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.loadUrl(ORIGIN + "/");
        handleIntent(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void runJs(String js) {
        runOnUiThread(() -> {
            if (webReady && web != null) web.evaluateJavascript(js, null);
            else pendingJs = js;
        });
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String act = intent.getAction();
        if (ACT_ACCEPT.equals(act)) {
            runJs("window.nativeCallAction?.('accept')");
        } else if (ACT_DECLINE.equals(act)) {
            cancelCallNotice();
            runJs("window.nativeCallAction?.('end')");
        } else if (ACT_OPEN_CHAT.equals(act)) {
            int idx = intent.getIntExtra("peer", -1);
            if (idx >= 0) runJs("window.nativeOpenChat?.(" + idx + ")");
        }
    }

    private void createChannels() {
        try {
            NotificationManager m = getSystemService(NotificationManager.class);
            if (m == null) return;
            NotificationChannel ring = new NotificationChannel("calls_ring", "Входящие звонки", NotificationManager.IMPORTANCE_HIGH);
            ring.setDescription("Звонки с рингтоном");
            ring.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            ring.enableVibration(true);
            ring.setVibrationPattern(new long[]{0, 1000, 700, 1000});
            ring.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            m.createNotificationChannel(ring);

            NotificationChannel ongoing = new NotificationChannel("calls_active", "Текущий звонок", NotificationManager.IMPORTANCE_LOW);
            ongoing.setDescription("Индикатор активного разговора");
            ongoing.setSound(null, null);
            m.createNotificationChannel(ongoing);

            NotificationChannel msg = new NotificationChannel("messages_v2", "Сообщения", NotificationManager.IMPORTANCE_HIGH);
            msg.setDescription("Новые сообщения в чатах");
            msg.enableVibration(true);
            m.createNotificationChannel(msg);
        } catch (Throwable ignored) {}
    }

    private void cancelCallNotice() {
        try {
            NotificationManager m = getSystemService(NotificationManager.class);
            if (m != null) m.cancel(CALL_ID);
        } catch (Throwable ignored) {}
    }

    private void setCallLocks(boolean active) {
        try {
            if (active) {
                if (wakeLock == null) {
                    PowerManager pm = getSystemService(PowerManager.class);
                    if (pm != null) wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nodeshift:call");
                }
                if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(2 * 3600 * 1000L);
                if (wifiLock == null) {
                    WifiManager wm = getApplicationContext().getSystemService(WifiManager.class);
                    if (wm != null) wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "nodeshift:wifi");
                }
                if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            } else {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            }
        } catch (Throwable ignored) {}
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] grants) {
        super.onRequestPermissionsResult(code, names, grants);
        try {
            if (code == Radio.REQUEST && radio != null && grants != null) radio.permissions(grants);
            if (code == CAPTURE && pending != null) {
                PermissionRequest r = pending;
                pending = null;
                boolean ok = grants != null && grants.length > 0;
                if (ok) for (int grant : grants) ok &= grant == PackageManager.PERMISSION_GRANTED;
                if (ok) r.grant(r.getResources()); else r.deny();
            }
        } catch (Throwable ignored) {}
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picker = null;
        }
    }

    public final class Bridge {
        @JavascriptInterface public void open(String url) {
            if (!url.matches("https://i[.]savsis[.]xyz/messenger/oauth/open[?]state=[a-f0-9]{48}") && !url.equals("https://nodeshift.space/")) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface public void notifications() {
            if (Build.VERSION.SDK_INT >= 33) {
                runOnUiThread(() -> {
                    try {
                        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 140);
                        }
                    } catch (Throwable ignored) {}
                });
            }
        }

        @JavascriptInterface public void audioMode(boolean active, boolean speaker) {
            runOnUiThread(() -> {
                try {
                    setCallLocks(active);
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) return;
                    if (active) {
                        setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
                        am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                        am.setSpeakerphoneOn(speaker);
                    } else {
                        am.setSpeakerphoneOn(false);
                        am.setMode(AudioManager.MODE_NORMAL);
                        setVolumeControlStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
                    }
                } catch (Throwable ignored) {}
            });
        }

        private Notification.Builder callBase(boolean ringing, String name, boolean video, PendingIntent open) {
            return new Notification.Builder(MainActivity.this, ringing ? "calls_ring" : "calls_active")
                .setSmallIcon(ringing ? android.R.drawable.sym_call_incoming : android.R.drawable.sym_action_call)
                .setContentTitle(name)
                .setContentText(ringing ? (video ? "Входящий видеозвонок" : "Входящий аудиозвонок") : (video ? "Идёт видеозвонок" : "Идёт звонок"))
                .setCategory(Notification.CATEGORY_CALL)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(open)
                .setOngoing(true);
        }

        @JavascriptInterface public void callNotice(String state, String who, boolean video) {
            runOnUiThread(() -> {
                try {
                    if ("end".equals(state)) {
                        cancelCallNotice();
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
                    NotificationManager m = getSystemService(NotificationManager.class);
                    if (m == null) return;
                    String name = (who == null || who.trim().isEmpty()) ? "Собеседник" : who.trim();
                    boolean ringing = "ring".equals(state);
                    int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
                    PendingIntent open = PendingIntent.getActivity(MainActivity.this, 1, new Intent(MainActivity.this, MainActivity.class), flags);
                    PendingIntent accept = PendingIntent.getActivity(MainActivity.this, 2, new Intent(MainActivity.this, MainActivity.class).setAction(ACT_ACCEPT), flags);
                    PendingIntent decline = PendingIntent.getActivity(MainActivity.this, 3, new Intent(MainActivity.this, MainActivity.class).setAction(ACT_DECLINE), flags);

                    if (ringing && Build.VERSION.SDK_INT >= 31 && (Build.VERSION.SDK_INT < 34 || m.canUseFullScreenIntent())) {
                        try {
                            Notification.Builder cb = callBase(true, name, video, open)
                                .setFullScreenIntent(open, true)
                                .setTimeoutAfter(45000);
                            Person caller = new Person.Builder().setName(name).setImportant(true).build();
                            Notification.CallStyle style = Notification.CallStyle.forIncomingCall(caller, decline, accept);
                            style.setIsVideo(video);
                            cb.setStyle(style);
                            m.notify(CALL_ID, cb.build());
                            return;
                        } catch (Throwable ignored) {}
                    }

                    Notification.Builder b = callBase(ringing, name, video, open);
                    if (ringing) {
                        b.setTimeoutAfter(45000);
                        if (Build.VERSION.SDK_INT < 34 || m.canUseFullScreenIntent()) {
                            b.setFullScreenIntent(open, true);
                        }
                        b.addAction(new Notification.Action.Builder(android.R.drawable.sym_call_outgoing, "Принять", accept).build());
                        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Отклонить", decline).build());
                    } else {
                        b.setUsesChronometer(true);
                        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Завершить", decline).build());
                    }
                    try {
                        m.notify(CALL_ID, b.build());
                    } catch (Throwable t) {
                        if (ringing) {
                            Notification.Builder safe = callBase(true, name, video, open)
                                .setTimeoutAfter(45000)
                                .addAction(new Notification.Action.Builder(android.R.drawable.sym_call_outgoing, "Принять", accept).build())
                                .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Отклонить", decline).build());
                            m.notify(CALL_ID, safe.build());
                        }
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface public void messageNotice(int peerIndex, String sender, String text) {
            runOnUiThread(() -> {
                try {
                    if (web == null || web.hasWindowFocus()) return;
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
                    NotificationManager m = getSystemService(NotificationManager.class);
                    if (m == null) return;
                    String title = (sender == null || sender.trim().isEmpty()) ? "nodeshift.pw" : sender.trim();
                    String body = (text == null || text.trim().isEmpty()) ? "Новое сообщение" : text.trim();
                    Intent openChat = new Intent(MainActivity.this, MainActivity.class).setAction(ACT_OPEN_CHAT).putExtra("peer", peerIndex);
                    PendingIntent open = PendingIntent.getActivity(MainActivity.this, 100 + Math.max(0, peerIndex), openChat, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                    Notification n = new Notification.Builder(MainActivity.this, "messages_v2")
                        .setContentTitle(title)
                        .setContentText(body)
                        .setSmallIcon(android.R.drawable.ic_dialog_email)
                        .setCategory(Notification.CATEGORY_MESSAGE)
                        .setVisibility(Notification.VISIBILITY_PRIVATE)
                        .setContentIntent(open)
                        .setAutoCancel(true)
                        .build();
                    m.notify(100 + Math.max(0, peerIndex % 500), n);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface public void notice(String event) {
            if ("call".equals(event)) callNotice("ring", "nodeshift.pw", false);
            else messageNotice(0, "nodeshift.pw", "Новое сообщение");
        }
    }

    @Override public void onBackPressed() { web.evaluateJavascript("window.backAction?.()", null); }
    @Override protected void onDestroy() {
        setCallLocks(false);
        cancelCallNotice();
        radio.close();
        lan.stop();
        web.destroy();
        super.onDestroy();
    }
}
