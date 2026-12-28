package com.doom.assistant;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import androidx.webkit.WebViewAssetLoader;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends AppCompatActivity {
    public static final String ACTION_INCOMING_CALL = "com.doom.assistant.INCOMING_CALL";
    public static final String ACTION_VOICE = "com.doom.assistant.VOICE";
    private WebView web; private FrameLayout root; private View callOverlay; private TextView callStatus; private boolean pendingVoice = false;
    private static final int REQ_PERM = 7001;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 26) { KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE); if (km != null && km.isKeyguardLocked()) km.requestDismissKeyguard(this, null); }

        root = new FrameLayout(this); root.setBackgroundColor(Color.parseColor("#030605"));
        web = new WebView(this); web.setBackgroundColor(Color.parseColor("#030605"));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true); s.setAllowContentAccess(true); s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true); s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " DOOMApp/1.0");
        // Local UI is served from https://appassets.androidplatform.net/assets/web/ so ES modules, relative
        // asset paths, fetch() and localStorage all work (file:// blocks <script type="module"> in WebView).
        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        final String LOCAL_URL = "https://appassets.androidplatform.net/assets/web/index.html";
        web.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, android.webkit.WebResourceRequest request) {
                try { android.webkit.WebResourceResponse r = assetLoader.shouldInterceptRequest(request.getUrl()); if (r != null) return r; } catch (Exception ignored) {}
                return super.shouldInterceptRequest(view, request);
            }
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // safety net: if #root is empty after load, show the reason instead of a blank screen
                view.evaluateJavascript("(function(){try{var r=document.getElementById('root');if(r&&r.childElementCount===0&&!window.__doomErrShown){window.__doomErrShown=true;r.innerHTML='<div style=\"color:#7dffb8;font-family:monospace;padding:24px;background:#030605;min-height:100vh\">'+(window.__doomFatal?('DOOM UI error: '+window.__doomFatal):'DOOM UI failed to start. Reload karo.')+'</div>';}}catch(e){}})()", null);
            }
            @Override public void onReceivedError(WebView view, android.webkit.WebResourceRequest request, android.webkit.WebResourceError error) {
                // never leave a blank screen: show the failing URL
                view.loadData("<html><body style='background:#030605;color:#7dffb8;font-family:monospace;padding:24px'>DOOM could not load: <br>" + request.getUrl() + "<br>" + error.getDescription() + "</body></html>", "text/html", "utf-8");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) { runOnUiThread(() -> request.grant(request.getResources())); }
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage m) { android.util.Log.i("DOOMWeb", m.message() + " @" + m.sourceId() + ":" + m.lineNumber()); return true; }
        });
        web.addJavascriptInterface(new Bridge(), "DoomNative");
        web.addJavascriptInterface(new PhoneBridge(), "DoomPhone");

        // Inject a fatal-error trap as early as possible so JS errors are visible, not blank.
        web.evaluateJavascript("window.addEventListener('error',function(e){window.__doomFatal=String(e.message||e.error||'unknown');});window.addEventListener('unhandledrejection',function(e){window.__doomFatal=String(e.reason);});", null);

        // Local mode: the full DOOM UI is bundled in assets/web (runs offline, talks to OpenAI directly).
        // Cloud mode is only used if the user explicitly configures a server URL on the login screen.
        String customServer = DoomApi.prefs(this).getString("server", "");
        if (customServer == null || customServer.trim().isEmpty()) {
            web.loadUrl(LOCAL_URL);
        } else {
            String start = DoomApi.base(this) + "/?app=1";
            String token = DoomApi.token(this); if (!token.isEmpty()) start += "#token=" + Uri.encode(token);
            web.loadUrl(start);
        }

        // Auto-detect contacts: new numbers / renamed contacts are picked up on the fly.
        try { ContactHelper.watchChanges(this); } catch (Exception ignored) {}
        requestRuntimePermissions();
        if (DoomApi.loggedIn(this)) { DoomService.start(this); TaskReminderReceiver.syncTasks(this); }
        handleIntent(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handleIntent(intent); }

    /** Executes DOOM phone commands directly from the local UI ("DoomPhone.run(JSON)"). */
    private class PhoneBridge {
        @JavascriptInterface public String run(String json) {
            try {
                JSONObject args = new JSONObject(json);
                DoomAccessibilityService svc = DoomAccessibilityService.instance;
                if (svc == null) { runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this, "DOOM Agent (Accessibility) enable karo — Settings me button hai", android.widget.Toast.LENGTH_LONG).show()); return "{\"ok\":false,\"error\":\"accessibility off\"}"; }
                JSONObject res = svc.execute(args);
                return res.toString();
            } catch (Exception e) { return "{\"ok\":false,\"error\":\"" + e.getMessage() + "\"}"; }
        }
    }

    private void handleIntent(Intent i) {
        if (i == null) return;
        if (ACTION_INCOMING_CALL.equals(i.getAction())) showCallOverlay(i.getStringExtra("number"));
        if (ACTION_VOICE.equals(i.getAction())) { web.evaluateJavascript("window.doomStartVoice && window.doomStartVoice()", null); }
        if (i.getBooleanExtra("from_notification", false)) { String tab = i.getStringExtra("tab"); if (tab != null) web.evaluateJavascript("window.doomOpenTab && window.doomOpenTab('" + tab + "')", null); }
    }

    /** JS bridge: the web UI calls these to sync token into native prefs and to control native features. */
    private class Bridge {
        @JavascriptInterface public void onToken(String token) {
            DoomApi.prefs(MainActivity.this).edit().putString("token", token == null ? "" : token).apply();
            if (token != null && !token.isEmpty()) { DoomApi.prefs(MainActivity.this).edit().putBoolean("service_on", true).apply(); runOnUiThread(() -> { DoomService.start(MainActivity.this); DoomKeepAlive.schedule(MainActivity.this); TaskReminderReceiver.syncTasks(MainActivity.this); }); }
        }
        @JavascriptInterface public void onLogout() { DoomKeepAlive.cancel(MainActivity.this); DoomApi.logout(MainActivity.this); DoomService.stop(MainActivity.this); }
        @JavascriptInterface public String getServer() { return DoomApi.base(MainActivity.this); }
        @JavascriptInterface public void setServer(String url) { DoomApi.prefs(MainActivity.this).edit().putString("server", url == null ? "" : url.trim()).apply(); runOnUiThread(() -> web.loadUrl(DoomApi.base(MainActivity.this) + "/?app=1")); }
        @JavascriptInterface public String getNativeStatus() {
            return "{\"accessibility\":" + DoomAccessibilityService.enabled(MainActivity.this) + ",\"service\":" + DoomService.running + ",\"overlay\":" + Settings.canDrawOverlays(MainActivity.this) + ",\"autoAnswer\":" + DoomApi.prefs(MainActivity.this).getBoolean("auto_answer", false) + ",\"listening\":" + DoomListener.isRunning() + ",\"alwaysListen\":" + DoomApi.prefs(MainActivity.this).getBoolean("always_listen", false) + "}";
        }
        @JavascriptInterface public void openAccessibilitySettings() { runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))); }
        @JavascriptInterface public void openNotificationListenerSettings() { runOnUiThread(() -> startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"))); }
        @JavascriptInterface public void openOverlaySettings() { runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())))); }
        @JavascriptInterface public void openBatterySettings() { runOnUiThread(() -> { Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())); try { startActivity(i); } catch (Exception e) { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } }); }
        @JavascriptInterface public void openDeviceAdmin() { runOnUiThread(() -> { Intent i = new Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN); i.putExtra(android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN, new android.content.ComponentName(MainActivity.this, LockReceiver.AdminReceiver.class)); i.putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Allow DOOM to lock your phone on command."); startActivity(i); }); }
        @JavascriptInterface public void setAutoAnswer(boolean on) { DoomApi.prefs(MainActivity.this).edit().putBoolean("auto_answer", on).apply(); }
        @JavascriptInterface public void setAlwaysListen(boolean on) {
            DoomApi.prefs(MainActivity.this).edit().putBoolean("always_listen", on).apply();
            runOnUiThread(() -> {
                if (on) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) requestRuntimePermissions();
                    DoomService.start(MainActivity.this);
                } else DoomListener.stop();
            });
        }
        @JavascriptInterface public boolean isListening() { return DoomListener.isRunning(); }
        @JavascriptInterface public void setOverlay(boolean on) { runOnUiThread(() -> { if (on) DoomOverlay.show(MainActivity.this); else DoomOverlay.hide(MainActivity.this); }); }
        @JavascriptInterface public boolean isOverlayVisible() { return DoomOverlay.isVisible(); }
        /** Payment mode: turn off DOOM's accessibility (payment apps block screens while an
         *  accessibility service is enabled) and stop the listener. */
        @JavascriptInterface public void setPaymentMode(boolean on) {
            DoomApi.prefs(MainActivity.this).edit().putBoolean("payment_mode", on).apply();
            runOnUiThread(() -> {
                if (on) {
                    DoomListener.stop();
                    DoomOverlay.hide(MainActivity.this);
                    try { Settings.Secure.putString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, ""); Settings.Secure.putInt(getContentResolver(), Settings.Secure.ACCESSIBILITY_ENABLED, 0); } catch (Exception ignored) {}
                    Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS); try { startActivity(i); } catch (Exception ignored) {}
                    Toast.makeText(MainActivity.this, "Payment mode ON — DOOM accessibility OFF. Payment ke baad wapas ON karo.", Toast.LENGTH_LONG).show();
                } else {
                    Toast.makeText(MainActivity.this, "Accessibility settings me DOOM Agent wapas ON karo", Toast.LENGTH_LONG).show();
                    try { startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); } catch (Exception ignored) {}
                }
            });
        }
        @JavascriptInterface public boolean isPaymentMode() { return DoomApi.prefs(MainActivity.this).getBoolean("payment_mode", false); }
        @JavascriptInterface public void startService() { runOnUiThread(() -> DoomService.start(MainActivity.this)); }
        @JavascriptInterface public void stopService() { runOnUiThread(() -> DoomService.stop(MainActivity.this)); }
        @JavascriptInterface public void requestPermissions() { runOnUiThread(MainActivity.this::requestRuntimePermissions); }
        @JavascriptInterface public void callPhone(String number) { runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(number)))); } catch (Exception ignored) {} }); }
    }

    // ---------- Incoming call overlay (shown over the lock screen) ----------
    private void showCallOverlay(String number) {
        if (callOverlay != null) { callStatus.setText("Incoming call · " + number); return; }
        callOverlay = buildCallOverlay(number);
        root.addView(callOverlay, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        DoomCallService.setListener((state, num) -> runOnUiThread(() -> {
            if (callStatus == null) return;
            if ("active".equals(state)) callStatus.setText("Call active · " + num + "\nDOOM is on the line");
            else if ("ringing".equals(state)) callStatus.setText("Incoming call · " + num);
            else if ("disconnected".equals(state)) hideCallOverlay();
        }));
    }
    private void hideCallOverlay() { if (callOverlay != null) { root.removeView(callOverlay); callOverlay = null; callStatus = null; } }

    private View buildCallOverlay(String number) {
        LinearLayout box = new LinearLayout(this); box.setOrientation(LinearLayout.VERTICAL); box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#F2030605")); box.setPadding(48, 80, 48, 80);
        TextView logo = new TextView(this); logo.setText("DOOM"); logo.setTextColor(Color.parseColor("#3DFF8F")); logo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 54); logo.setTypeface(Typeface.create("serif", Typeface.BOLD)); logo.setGravity(Gravity.CENTER); logo.setShadowLayer(24, 0, 0, Color.parseColor("#3DFF8F"));
        box.addView(logo);
        TextView sub = new TextView(this); sub.setText("SOVEREIGN AI · CALL SECRETARY"); sub.setTextColor(Color.parseColor("#7DFFB8")); sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12); sub.setLetterSpacing(0.2f); sub.setGravity(Gravity.CENTER); box.addView(sub);
        callStatus = new TextView(this); callStatus.setText("Incoming call · " + number); callStatus.setTextColor(Color.parseColor("#EAFFF2")); callStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20); callStatus.setGravity(Gravity.CENTER); callStatus.setPadding(0, 70, 0, 70); box.addView(callStatus);

        LinearLayout row1 = new LinearLayout(this); row1.setOrientation(LinearLayout.HORIZONTAL); row1.setGravity(Gravity.CENTER);
        Button reject = mkBtn("REJECT", "#FF4D4D", "#2A0B0B"); Button answer = mkBtn("ANSWER", "#3DFF8F", "#03200F");
        reject.setOnClickListener(v -> { if (DoomCallService.INSTANCE != null) DoomCallService.INSTANCE.end(); hideCallOverlay(); });
        answer.setOnClickListener(v -> { if (DoomCallService.INSTANCE != null) { DoomCallService.INSTANCE.answer(); if (DoomApi.prefs(this).getBoolean("auto_answer", false)) { DoomCallService.INSTANCE.speaker(true); } } });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f); lp.setMargins(12, 0, 12, 0);
        row1.addView(reject, lp); row1.addView(answer, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)); box.addView(row1);

        Button ai = mkBtn("🤖 LET DOOM HANDLE IT (AI ANSWER)", "#3DFF8F", "#03200F"); ai.setPadding(24, 28, 24, 28);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); lp2.setMargins(0, 28, 0, 0);
        ai.setOnClickListener(v -> {
            DoomCallService.INSTANCE.answer(); DoomCallService.INSTANCE.speaker(true);
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                android.widget.Toast.makeText(this, "DOOM is talking to the caller…", android.widget.Toast.LENGTH_LONG).show();
                if (callStatus != null) callStatus.setText("Call active · DOOM is speaking\n" + number);
            }, 600);
        });
        box.addView(ai, lp2);

        Button mute = mkBtn("MUTE DOOM'S VOICE", "#7DFFB8", "#0A1A12"); mute.setOnClickListener(v -> { DoomVoice.speakMuted = !DoomVoice.speakMuted; android.widget.Toast.makeText(this, DoomVoice.speakMuted ? "DOOM silent during calls" : "DOOM voice ON", android.widget.Toast.LENGTH_SHORT).show(); });
        LinearLayout.LayoutParams lp3 = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); lp3.setMargins(0, 12, 0, 0); box.addView(mute, lp3);

        TextView tip = new TextView(this); tip.setText("DOOM will greet the caller and ask how to help. This screen shows over the lock screen."); tip.setTextColor(Color.parseColor("#7FA892")); tip.setGravity(Gravity.CENTER); tip.setPadding(0, 40, 0, 0); box.addView(tip);
        return box;
    }
    private Button mkBtn(String text, String fg, String bg) {
        Button b = new Button(this); b.setText(text); b.setTextColor(Color.parseColor(fg)); b.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD)); b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15); b.setAllCaps(false);
        GradientDrawable g = new GradientDrawable(); g.setCornerRadius(36); g.setColor(Color.parseColor(bg)); g.setStroke(3, Color.parseColor(fg)); b.setBackground(g);
        return b;
    }

    // ---------- permissions ----------
    private void requestRuntimePermissions() {
        List<String> need = new ArrayList<>();
        String[] perms = { Manifest.permission.RECORD_AUDIO, Manifest.permission.CALL_PHONE, Manifest.permission.ANSWER_PHONE_CALLS, Manifest.permission.READ_CONTACTS, Manifest.permission.READ_PHONE_STATE, Manifest.permission.CAMERA };
        for (String p : perms) if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) need.add(p);
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!need.isEmpty()) ActivityCompat.requestPermissions(this, need.toArray(new String[0]), REQ_PERM);
        try { NotificationManager nm = getSystemService(NotificationManager.class); if (!nm.isNotificationPolicyAccessGranted()) { /* DND access optional */ } } catch (Exception ignored) {}
    }

    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); if (DoomApi.loggedIn(this)) { DoomService.start(this); DoomKeepAlive.schedule(this); } }
    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
    @Override protected void onDestroy() { if (web != null) { web.destroy(); web = null; } super.onDestroy(); }
}
