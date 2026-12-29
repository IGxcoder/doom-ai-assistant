package com.doom.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.SearchManager;
import android.bluetooth.BluetoothAdapter;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The hands of DOOM. Executes a JSON "args" object: tap / type / open app / scroll / screenshot /
 * call / answer call / volume / torch / brightness / media / battery / wifi / bluetooth / lock / whatsapp ...
 */
public class DoomAccessibilityService extends AccessibilityService {
    public static DoomAccessibilityService instance;
    private final Handler h = new Handler(Looper.getMainLooper());
    private CameraManager.TorchCallback torchCb;
    private boolean torchOn = false;

    private long lastVolKeyDown = 0; // debounce for volume-key wake

    @Override protected void onServiceConnected() {
        super.onServiceConnected(); instance = this;
        // Floating DOOM button — works over every app AND the lock screen.
        try { DoomOverlay.show(this); } catch (Exception ignored) {}
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) { }
    @Override public void onInterrupt() { }
    @Override public void onDestroy() { instance = null; try { DoomOverlay.hide(this); } catch (Exception ignored) {} super.onDestroy(); }

    /**
     * Volume-key wake: pressing & holding BOTH volume keys (or double-pressing one) starts the
     * one-shot voice listen. Returns false so the system still handles volume normally.
     */
    @Override protected boolean onKeyEvent(KeyEvent event) {
        try {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    long now = System.currentTimeMillis();
                    // Both keys down within 600ms = wake. Also a single long-press (>700ms) wakes.
                    boolean otherDown = code == KeyEvent.KEYCODE_VOLUME_UP
                            ? (now - volDownLast < 600)
                            : (now - volUpLast < 600);
                    if (otherDown && now - lastVolKeyDown > 1500) {
                        lastVolKeyDown = now;
                        triggerVoiceWake();
                    }
                    if (code == KeyEvent.KEYCODE_VOLUME_UP) volUpLast = now; else volDownLast = now;
                } else if (event.getAction() == KeyEvent.ACTION_UP) {
                    long held = System.currentTimeMillis() - (code == KeyEvent.KEYCODE_VOLUME_UP ? volUpLast : volDownLast);
                    if (held >= 700 && System.currentTimeMillis() - lastVolKeyDown > 1500) {
                        lastVolKeyDown = System.currentTimeMillis();
                        triggerVoiceWake();
                    }
                }
            }
        } catch (Exception ignored) {}
        return false; // let the system handle volume changes normally
    }
    private long volUpLast = 0, volDownLast = 0;

    /** Start a one-shot listening session (does not require Always Listening to be on). */
    private void triggerVoiceWake() {
        try {
            if (DoomApi.prefs(this).getBoolean("always_listen", false)) {
                // Always listening is already running: just nudge it to listen now.
                DoomListener.wakeNow(this);
            } else {
                DoomListener.listenOnce(this);
            }
        } catch (Exception e) { /* ignore */ }
    }

    public static boolean enabled(Context c) {
        try {
            String s = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            return s != null && s.toLowerCase().contains(c.getPackageName().toLowerCase() + "/" + DoomAccessibilityService.class.getName().toLowerCase());
        } catch (Exception e) { return false; }
    }

    private AccessibilityNodeInfo root() { return getRootInActiveWindow(); }

    private List<AccessibilityNodeInfo> findAll(AccessibilityNodeInfo root, String text) {
        List<AccessibilityNodeInfo> out = new ArrayList<>();
        if (root == null) return out;
        CharSequence t = root.getText(); CharSequence d = root.getContentDescription();
        String tl = text.toLowerCase();
        if ((t != null && t.toString().toLowerCase().contains(tl)) || (d != null && d.toString().toLowerCase().contains(tl))) out.add(root);
        for (int i = 0; i < root.getChildCount(); i++) out.addAll(findAll(root.getChild(i), text));
        return out;
    }
    private AccessibilityNodeInfo findByViewId(AccessibilityNodeInfo root, String id) {
        if (root == null) return null;
        if (id.equals(root.getViewIdResourceName())) return root;
        for (int i = 0; i < root.getChildCount(); i++) { AccessibilityNodeInfo n = findByViewId(root.getChild(i), id); if (n != null) return n; }
        return null;
    }
    private AccessibilityNodeInfo findEditable(AccessibilityNodeInfo root) {
        if (root == null) return null;
        if (root.isEditable() || (root.getClassName() != null && root.getClassName().toString().contains("EditText"))) return root;
        for (int i = 0; i < root.getChildCount(); i++) { AccessibilityNodeInfo n = findEditable(root.getChild(i)); if (n != null) return n; }
        return null;
    }

    private void gesture(float x1, float y1, float x2, float y2, long ms, Runnable done) {
        Path p = new Path(); p.moveTo(x1, y1); if (x1 != x2 || y1 != y2) p.lineTo(x2, y2);
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, ms)).build();
        dispatchGesture(g, new GestureResultCallback() { @Override public void onCompleted(GestureDescription gd) { if (done != null) done.run(); } @Override public void onCancelled(GestureDescription gd) { if (done != null) done.run(); } }, null);
    }

    /** Blocking-ish helper: runs an action then waits `ms` (called on a worker thread). */
    private final Object lock = new Object();

    public JSONObject execute(JSONObject args) {
        JSONObject res = new JSONObject();
        if (args == null) { try { res.put("ok", false); res.put("error", "no args"); } catch (Exception ignored) {} return res; }
        String action = args.optString("action", "");
        // Privacy guard: on the LOCK SCREEN do not allow sensitive actions (contacts, calls,
        // WhatsApp, photos, payments, opening privacy apps). Only unlock is allowed there.
        if (isLocked() && !"unlock".equals(action) && !"lock".equals(action) && !"notify".equals(action)) {
            boolean sensitive = action.equals("call") || action.equals("whatsapp") || action.equals("pay") || action.equals("qr")
                    || action.equals("open_app") || action.equals("launch") || action.equals("open") || action.equals("camera") || action.equals("screenshot");
            if (sensitive) {
                try { res.put("ok", false); res.put("error", "Phone locked — pehle unlock karo (say: open the lock)"); } catch (Exception ignored) {}
                notifySelf("DOOM", "Phone locked hai — privacy ke liye ye action abhi nahi hoga. 'Open the lock' bolo.");
                return res;
            }
        }
        try {
            switch (action) {
                case "open": doOpen(args); break;
                case "open_app": doOpenApp(args.optString("app", ""), args.optString("package", "")); break;
                case "launch": doOpenApp("", args.optString("app", args.optString("package", ""))); break;
                case "open_url": {
                    String url = args.optString("url", ""); if (!url.startsWith("http")) url = "https://" + url.startsWith("/") + url;
                    start(Intent.ACTION_VIEW, Uri.parse(url)); break;
                }
                case "tap": doTap(args); break;
                case "type": doType(args.optString("text", "")); break;
                case "set_text": doSetText(args.optString("text", "")); break;
                case "scroll": doScroll(args.optString("direction", "down")); break;
                case "back": h.post(() -> performGlobalAction(GLOBAL_ACTION_BACK)); break;
                case "home": h.post(() -> performGlobalAction(GLOBAL_ACTION_HOME)); break;
                case "recents": h.post(() -> performGlobalAction(GLOBAL_ACTION_RECENTS)); break;
                case "notify": notifySelf(args.optString("title", "DOOM"), args.optString("text", "")); break;
                case "call": doCall(args.optString("number", ""), args.optString("contact", "")); break;
                case "call_answer": answerCall(); break;
                case "call_end": endCall(); break;
                case "call_reject": endCall(); break;
                case "reply_call": DoomCallService.speakToCall(args.optString("text", "")); break;
                case "speaker": setSpeaker(args.optBoolean("on", true)); break;
                case "screenshot": doScreenshot(args.optString("description", "")); break;
                case "volume": {
                    AudioManager am = DeviceState.audio(this); int level = args.optInt("level", 50);
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC); am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(max * level / 100f), 0); break;
                }
                case "volume_up": sendMediaKey(KeyEvent.KEYCODE_VOLUME_UP); break;
                case "volume_down": sendMediaKey(KeyEvent.KEYCODE_VOLUME_DOWN); break;
                case "mute": DeviceState.audio(this).setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0); break;
                case "brightness": DeviceState.setBrightness(this, args.optInt("level", 128)); break;
                case "torch": setTorch(args.optBoolean("on", true)); break;
                case "media": sendMediaKey(mediaCode(args.optString("key", "play"))); break;
                case "battery": res.put("battery", DeviceState.battery(this)); res.put("charging", DeviceState.charging(this)); break;
                case "wifi": setWifi(args.optBoolean("on", true)); break;
                case "bluetooth": setBluetooth(args.optBoolean("on", true)); break;
                case "dnd": setDoNotDisturb(); break;
                case "camera": startLaunch(this, getPackageManager().getLaunchIntentForPackage("com.android.camera2") != null ? getPackageManager().getLaunchIntentForPackage("com.android.camera2") : getPackageManager().getLaunchIntentForPackage("com.android.camera")); break;
                case "lock": LockReceiver.lockNow(this); break;
                case "sleep": LockReceiver.lockNow(this); break;
                case "unlock": doUnlock(); break;
                case "stay_awake": LockReceiver.stayAwake(this, args.optBoolean("on", true)); break;
                case "whatsapp": doWhatsApp(args.optString("contact", ""), args.optString("message", "")); break;
                case "search": doSearch(args.optString("query", args.optString("text", "")), args.optString("app", "")); break;
                case "download": doDownload(args.optString("query", args.optString("text", "")), args.optString("app", "")); break;
                case "alarm": doSetAlarm(args.optInt("hour", -1), args.optInt("minute", 0), args.optString("label", "DOOM Alarm")); break;
                case "reminder": doSetReminder(args.optLong("whenMs", 0), args.optString("title", "Reminder")); break;
                case "timer": doSetTimer(args.optInt("seconds", 60), args.optString("label", "DOOM Timer")); break;
                case "pay": doPay(args.optString("contact", ""), args.optString("amount", ""), args.optString("note", "")); break;
                case "qr": doPaymentQR(args.optString("app", "")); break;
                case "play": doPlay(args.optString("query", ""), args.optString("app", "")); break;
                case "raw_shell": break;
                case "wait": Thread.sleep(Math.min(8000, args.optLong("ms", 1000))); break;
                case "read_screen": {
                    CharSequence t = readScreen(); res.put("text", t == null ? "" : t.toString()); break;
                }
                default: res.put("ok", false); res.put("error", "Unknown action: " + action); return res;
            }
            res.put("ok", true); res.put("action", action);
        } catch (Exception e) { try { res.put("ok", false); res.put("error", e.getMessage()); } catch (Exception ignored) {} }
        return res;
    }

    // ---------- actions ----------
    private boolean isLocked() {
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                android.app.KeyguardManager km = (android.app.KeyguardManager) getSystemService(KEYGUARD_SERVICE);
                return km != null && km.isDeviceLocked();
            }
        } catch (Exception ignored) {}
        return false;
    }
    private void nosleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
    private void start(String action, Uri uri) { Intent i = new Intent(action, uri); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(i); }
    private void startLaunch(Context c, Intent i) { if (i != null) { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(i); } }
    private void launchIntent(Intent i) { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); try { super.startActivity(i); } catch (Exception e) { getApplicationContext().startActivity(i); } }

    private void doOpen(JSONObject args) {
        String target = args.optString("target", args.optString("app", args.optString("url", "")));
        String t = target == null ? "" : target.trim();
        // A package name like com.whatsapp is an app, not a website.
        boolean looksLikePackage = t.startsWith("com.") || t.startsWith("org.") || t.startsWith("net.") || t.startsWith("in.") || t.startsWith("io.");
        if (!looksLikePackage && (t.startsWith("http") || t.contains(".com/") || t.contains("."))) {
            start("android.intent.action.VIEW", Uri.parse(t.startsWith("http") ? t : "https://" + t));
        } else doOpenApp(t, args.optString("package", ""));
    }

    private void doOpenApp(String app, String pkg) {
        String query = (app == null ? "" : app).trim();
        // Do NOT auto-open any app store (Play Store / vivo App Store) when the app name is missing
        // or generic — that was why "open <app>" landed on the store. Ask the user instead.
        if (pkg == null || pkg.isEmpty()) {
            if (query.isEmpty() || AppResolver.isGenericStore(query)) {
                notifySelf("DOOM", "Kaunsa app kholna hai, Master? App ka naam bolo.");
                return;
            }
        }
        // Try candidates in order until one actually launches on THIS phone.
        // (The hardcoded MAP has generic package names like com.android.camera2 — on Vivo/Oppo
        //  the camera app has a different package, so we must fall through to label search.)
        if (pkg != null && !pkg.isEmpty() && tryLaunchPackage(pkg)) return;
        String byMap = AppResolver.packageFor(query);
        if (byMap != null && !byMap.isEmpty() && !byMap.equals(pkg) && tryLaunchPackage(byMap)) return;
        String byLabel = AppResolver.packageByLabel(this, query);
        if (byLabel != null && !byLabel.isEmpty() && tryLaunchPackage(byLabel)) return;
        // Not found and not installed: do NOT fall back to a store / web search.
        notifySelf("DOOM", "App nahi mila: " + query + ". Kya naam sahi hai, Master?");
    }

    /** Try to launch a package; returns true if it launched on this device. */
    private boolean tryLaunchPackage(String pkg) {
        try {
            Intent li = getPackageManager().getLaunchIntentForPackage(pkg);
            if (li != null) { li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED); launchIntent(li); return true; }
            Intent lp = getPackageManager().getLeanbackLaunchIntentForPackage(pkg);
            if (lp != null) { lp.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(lp); return true; }
        } catch (Exception ignored) {}
        return false;
    }

    private void doTap(JSONObject args) {
        if (args.has("text")) {
            AccessibilityNodeInfo root = root(); List<AccessibilityNodeInfo> nodes = findAll(root, args.optString("text"));
            if (!nodes.isEmpty()) {
                AccessibilityNodeInfo n = nodes.get(0);
                if (!n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) { Rect r = new Rect(); n.getBoundsInScreen(r); gesture(r.centerX(), r.centerY(), r.centerX(), r.centerY(), 50, null); }
                return;
            }
            // not found as text: try view id or coordinate fallback
        }
        if (args.has("id")) { AccessibilityNodeInfo n = findByViewId(root(), args.optString("id")); if (n != null) { if (!n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) { Rect r = new Rect(); n.getBoundsInScreen(r); gesture(r.centerX(), r.centerY(), r.centerX(), r.centerY(), 50, null); } return; } }
        float x = (float) args.optDouble("x", -1), y = (float) args.optDouble("y", -1);
        if (x >= 0 && y >= 0) gesture(x, y, x, y, 50, null);
    }

    private void doType(String text) {
        AccessibilityNodeInfo n = findEditable(root());
        if (n != null) {
            n.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            android.os.Bundle b = new android.os.Bundle(); b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) { n.performAction(AccessibilityNodeInfo.ACTION_CLICK); nosleep(300); n = findEditable(root()); if (n != null) n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b); }
        }
    }
    private void doSetText(String text) { doType(text); }

    private void doScroll(String direction) {
        DisplayMetrics dm = getResources().getDisplayMetrics(); float cx = dm.widthPixels / 2f, cy = dm.heightPixels / 2f;
        AccessibilityNodeInfo root = root();
        if (root != null) {
            int act = "up".equals(direction) ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD;
            if (root.performAction(act)) return;
        }
        boolean up = "up".equals(direction);
        gesture(cx, up ? cy + 500 : cy - 500, cx, up ? cy - 500 : cy + 500, 300, null);
    }

    private void notifySelf(String title, String text) {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, DoomApp.CH_ALERTS).setSmallIcon(R.drawable.ic_doom).setContentTitle(title).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(pi).build();
        NotificationManager nm = getSystemService(NotificationManager.class); nm.notify((int) (System.currentTimeMillis() % 100000), n);
    }

    /**
     * Search: "search <X> on YouTube" -> opens YouTube and runs the search; no app -> web search.
     */
    private void doSearch(String query, String app) {
        String q = query == null ? "" : query.trim();
        if (q.isEmpty()) return;
        String a = app == null ? "" : app.trim().toLowerCase(Locale.ROOT);
        if (a.isEmpty() && q.contains(" on ")) {
            // "<query> on <app>"
            int idx = q.toLowerCase(Locale.ROOT).lastIndexOf(" on ");
            if (idx > 0) { a = q.substring(idx + 4).trim(); q = q.substring(0, idx).trim(); }
        }
        if (a.isEmpty()) {
            // no app mentioned -> system/web search
            Intent i = new Intent(android.content.Intent.ACTION_WEB_SEARCH);
            i.putExtra(android.app.SearchManager.QUERY, q); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchIntent(i); return;
        }
        if (a.contains("youtube")) {
            // open YouTube, then search inside it: https://www.youtube.com/results?search_query=...
            try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception ignored) {}
        }
        if (a.contains("play store") || a.equals("playstore") || a.equals("store")) {
            try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception ignored) {}
        }
        if (a.contains("amazon")) {
            try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.amazon.in/s?k=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception ignored) {}
        }
        if (a.contains("flipkart")) {
            try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.flipkart.com/search?q=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception ignored) {}
        }
        if (a.contains("maps") || a.contains("google maps")) {
            try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception ignored) {}
        }
        // generic: open the app then type into its search box (best-effort)
        doOpenApp(a, "");
        nosleep(1800);
        doType(q);
        // try to hit a visible "search" / "go" button, else leave it for the user
        nosleep(400);
        try {
            List<AccessibilityNodeInfo> btn = findAll(root(), "search");
            if (btn.isEmpty()) btn = findAll(root(), "Search");
            if (!btn.isEmpty()) btn.get(0).performAction(AccessibilityNodeInfo.ACTION_CLICK);
        } catch (Exception ignored) {}
    }

    /**
     * Alarm: set an alarm via the system AlarmClock intent (opens the clock app's alarm editor).
     */
    private void doSetAlarm(int hour, int minute, String label) {
        if (hour < 0) { try { launchIntent(new Intent("android.intent.action.SHOW_ALARMS")); } catch (Exception ignored) {} return; }
        try {
            // AlarmClock intents (not AlarmManager) are the public API for setting an alarm
            Intent i = new Intent(android.provider.AlarmClock.ACTION_SET_ALARM);
            i.putExtra(android.provider.AlarmClock.EXTRA_HOUR, hour);
            i.putExtra(android.provider.AlarmClock.EXTRA_MINUTES, minute);
            i.putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, label == null ? "DOOM Alarm" : label);
            i.putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, true);
            launchIntent(i);
        } catch (Exception e) { notifySelf("DOOM", "Alarm set nahi hua: " + e.getMessage()); }
    }

    /** Reminder: schedule an alarm that fires once at `whenMs` and shows a notification. */
    private void doSetReminder(long whenMs, String title) {
        if (whenMs <= 0) whenMs = System.currentTimeMillis() + 60000;
        try {
            android.app.AlarmManager am = (android.app.AlarmManager) getSystemService(ALARM_SERVICE);
            Intent bi = new Intent(this, TaskReminderReceiver.class);
            bi.putExtra("title", "DOOM Reminder"); bi.putExtra("text", title == null ? "Reminder" : title);
            bi.putExtra("id", (int) (System.currentTimeMillis() % 100000) + 3000);
            PendingIntent pi = PendingIntent.getBroadcast(this, (int) (whenMs % 100000), bi, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, whenMs, pi);
            else am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, whenMs, pi);
            notifySelf("DOOM", "Reminder set: " + (title == null ? "" : title));
        } catch (Exception e) { notifySelf("DOOM", "Reminder fail: " + e.getMessage()); }
    }

    /** Timer: countdown timer via the system timer intent. */
    private void doSetTimer(int seconds, String label) {
        try {
            Intent i = new Intent("android.intent.action.SET_TIMER");
            i.putExtra("android.intent.extra.alarm.LENGTH", Math.max(1, seconds));
            i.putExtra("android.intent.extra.alarm.MESSAGE", label == null ? "DOOM Timer" : label);
            i.putExtra("android.intent.extra.alarm.SKIP_UI", true);
            launchIntent(i);
        } catch (Exception e) { notifySelf("DOOM", "Timer fail: " + e.getMessage()); }
    }

    /** Play: search and play a song/video on YouTube Music/YouTube or the music app. */
    private void doPlay(String query, String app) {
        String q = query == null ? "" : query.trim();
        String a = app == null ? "" : app.trim().toLowerCase(Locale.ROOT);
        if (q.isEmpty()) { sendMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY); return; }
        // YouTube Music search-play if installed, else YouTube search, else media search intent
        if (a.contains("spotify")) { doOpenApp("Spotify", ""); nosleep(1500); doType(q); return; }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://music.youtube.com/search?q=" + Uri.encode(q)));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(i); return;
        } catch (Exception ignored) {}
        try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {}
    }

    /**
     * Pay: open a UPI payment to a contact/number. Uses the system UPI intent (GPay/PhonePe/
     * Paytm picker). For contacts, looks up the number first. NOTE: it only OPENS the payment
     * app prefilled — the user must confirm (amount is passed as a hint when known).
     */
    private void doPay(String contact, String amount, String note) {
        String vpa = contact == null ? "" : contact.trim();
        if (vpa.isEmpty()) { notifySelf("DOOM", "Kisko pay karna hai, Master?"); return; }
        if (!vpa.contains("@")) {
            String num = ContactHelper.lookupNumber(this, vpa);
            if (num != null) vpa = num.replaceAll("[^0-9+]", "");
        }
        String amt = amount == null ? "" : amount.replaceAll("[^0-9.]", "");
        // Standard UPI URI: upi://pay?pa=<vpa>&am=<amount>&cu=INR&tn=<note>
        StringBuilder uri = new StringBuilder("upi://pay?pa=" + Uri.encode(vpa));
        if (!amt.isEmpty()) uri.append("&am=").append(Uri.encode(amt)).append("&cu=INR");
        if (note != null && !note.isEmpty()) uri.append("&tn=").append(Uri.encode(note));
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uri.toString()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(i);
            notifySelf("DOOM", "Payment app khul gaya — confirm karke pay karo.");
        } catch (Exception e) { notifySelf("DOOM", "UPI app nahi mila: " + e.getMessage()); }
    }

    /** Payment QR: open the user's own receive-QR (GPay/PhonePe/Paytm scan screen). */
    private void doPaymentQR(String app) {
        String a = app == null ? "" : app.trim().toLowerCase(Locale.ROOT);
        String[] pkgs;
        if (a.contains("phonepe")) pkgs = new String[]{"com.phonepe.app"};
        else if (a.contains("paytm")) pkgs = new String[]{"net.one97.paytm"};
        else pkgs = new String[]{"com.google.android.apps.nbu.paisa.user", "com.phonepe.app", "net.one97.paytm"};
        for (String p : pkgs) {
            try {
                Intent li = getPackageManager().getLaunchIntentForPackage(p);
                if (li != null) {
                    li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    launchIntent(li);
                    // Best-effort: try to open the QR / receive screen via deep links
                    nosleep(1200);
                    String[] deep = p.contains("phonepe") ? new String[]{"phonepe://pay?type=qr"} : p.contains("paytm") ? new String[]{"paytmmp://qr"} : new String[]{"tez://upi/receive"};
                    for (String d : deep) { try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse(d)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); break; } catch (Exception ignored) {} }
                    return;
                }
            } catch (Exception ignored) {}
        }
        notifySelf("DOOM", "Payment app nahi mila (GPay/PhonePe/Paytm)");
    }

    /**
     * Download: opens the appropriate store/search page for the item.
     * e.g. "download WhatsApp" -> Play Store app page; "download this song" -> YouTube search.
     */
    private void doDownload(String query, String app) {
        String q = query == null ? "" : query.trim();
        if (q.isEmpty()) return;
        // best effort: check if the query looks like an app -> Play Store search
        try {
            launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return;
        } catch (Exception ignored) {}
        try { launchIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/search?q=" + Uri.encode(q))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {}
    }

    /**
     * Unlock: wake the screen, dismiss the keyguard (if allowed), and bring DOOM's UI up so
     * the user can use the phone immediately after "open the lock".
     */
    private void doUnlock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "DOOM::unlock");
                wl.acquire(5000);
            }
        } catch (Exception ignored) {}
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                android.app.KeyguardManager km = (android.app.KeyguardManager) getSystemService(KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) km.requestDismissKeyguard(null, null);
            }
        } catch (Exception ignored) {}
        // Bring DOOM up (it has setShowWhenLocked + requestDismissKeyguard in MainActivity)
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launchIntent(i);
        } catch (Exception ignored) {}
    }

    private void doCall(String number, String contact) {
        String num = number;
        if ((num == null || num.isEmpty()) && contact != null && !contact.isEmpty()) num = ContactHelper.lookupNumber(this, contact);
        if (num == null || num.isEmpty()) {
            // Nothing found — tell the user clearly and open the dialer so they can call manually.
            notifySelf("DOOM", "Contact/number nahi mila: " + contact);
            try { Intent d = new Intent(Intent.ACTION_DIAL); d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(d); } catch (Exception ignored) {}
            return;
        }
        num = num.replaceAll("\\s+", "");
        Intent i = new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(num))); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { launchIntent(i); } catch (Exception e) {
            // ACTION_CALL failed (e.g. CALL_PHONE permission denied) -> open dialer with the number pre-filled.
            try { Intent d = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(num))); d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); launchIntent(d); } catch (Exception ignored) {}
        }
    }

    private void answerCall() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                android.telecom.TelecomManager tm = (android.telecom.TelecomManager) getSystemService(TELECOM_SERVICE);
                if (tm != null) {
                    if (Build.VERSION.SDK_INT >= 26 && tm.isInCall()) { tm.acceptRingingCall(); return; }
                }
            } catch (Exception ignored) {}
        }
        // fallback: open the in-call screen and press Answer via accessibility
        if (DoomCallService.INSTANCE != null) DoomCallService.INSTANCE.answer();
    }
    private void endCall() {
        try { if (DoomCallService.INSTANCE != null) { DoomCallService.INSTANCE.end(); return; } } catch (Exception ignored) {}
        try { android.telecom.TelecomManager tm = (android.telecom.TelecomManager) getSystemService(TELECOM_SERVICE); if (tm != null && Build.VERSION.SDK_INT >= 28) tm.endCall(); } catch (Exception ignored) {}
    }
    private void setSpeaker(boolean on) {
        try { AudioManager am = DeviceState.audio(this); am.setMode(AudioManager.MODE_IN_CALL); if (Build.VERSION.SDK_INT >= 31) am.setCommunicationDevice(on ? am.getAvailableCommunicationDevices().get(0) : am.getAvailableCommunicationDevices().get(0)); am.setSpeakerphoneOn(on); } catch (Exception ignored) {}
    }

    private void doScreenshot(String description) {
        try {
            // Use TakeScreenshotCallback (android 30+) via reflection-friendly inner class name resolver
            if (Build.VERSION.SDK_INT >= 30) {
                android.accessibilityservice.AccessibilityService.TakeScreenshotCallback cb = new android.accessibilityservice.AccessibilityService.TakeScreenshotCallback() {
                    @Override public void onSuccess(android.accessibilityservice.AccessibilityService.ScreenshotResult result) {
                        try {
                            File dir = new File(getExternalFilesDir(null), "screenshots"); dir.mkdirs();
                            File f = new File(dir, "doom_" + System.currentTimeMillis() + ".png");
                            Bitmap bmp = Bitmap.wrapHardwareBuffer(result.getHardwareBuffer(), result.getColorSpace()).copy(Bitmap.Config.ARGB_8888, false);
                            try (FileOutputStream os = new FileOutputStream(f)) { bmp.compress(Bitmap.CompressFormat.PNG, 100, os); }
                            bmp.recycle();
                            notifySelf("DOOM screenshot saved", f.getAbsolutePath() + (description.isEmpty() ? "" : "\n" + description));
                        } catch (Exception e) { notifySelf("DOOM", "Screenshot save failed: " + e.getMessage()); }
                    }
                    @Override public void onFailure(int errorCode) { notifySelf("DOOM", "Screenshot failed (code " + errorCode + ")"); }
                };
                takeScreenshot(0, getMainExecutor(), cb);
            } else {
                startLaunch(this, new Intent(MediaStore.ACTION_IMAGE_CAPTURE));
            }
        } catch (Exception e) { notifySelf("DOOM", "Screenshot error: " + e.getMessage()); }
    }

    private int mediaCode(String key) {
        switch (key.toLowerCase()) {
            case "pause": case "stop": return KeyEvent.KEYCODE_MEDIA_STOP;
            case "next": return KeyEvent.KEYCODE_MEDIA_NEXT;
            case "prev": case "previous": return KeyEvent.KEYCODE_MEDIA_PREVIOUS;
            default: return KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        }
    }
    private void sendMediaKey(int code) {
        AudioManager am = DeviceState.audio(this); if (am != null) { am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code)); am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code)); }
    }
    private void setTorch(boolean on) {
        try {
            torchOn = on; CameraManager cm = (CameraManager) getSystemService(CAMERA_SERVICE); String id = cm.getCameraIdList()[0];
            cm.setTorchMode(id, on);
        } catch (Exception ignored) {}
    }
    private void setWifi(boolean on) { DeviceState.setWifi(this, on); }
    @SuppressWarnings("deprecation")
    private void setBluetooth(boolean on) { try { BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter(); if (a != null) { if (Build.VERSION.SDK_INT >= 33) { start("android.settings.BLUETOOTH_SETTINGS", null); } else { if (on) a.enable(); else a.disable(); } } } catch (Exception ignored) {} }
    private void setDoNotDisturb() { try { NotificationManager nm = getSystemService(NotificationManager.class); if (nm != null) nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY); } catch (Exception ignored) {} }

    private void doWhatsApp(String contact, String message) {
        if (contact == null || contact.isEmpty()) return;
        String num = ContactHelper.lookupNumber(this, contact);
        if (num == null) num = contact.startsWith("+") ? contact : ("+91" + contact.replaceAll("\\D", ""));
        num = num.replaceAll("\\D", "");
        try { start("android.intent.action.VIEW", Uri.parse("https://wa.me/" + num)); }
        catch (Exception e) { start("android.intent.action.VIEW", Uri.parse("https://wa.me/" + num)); }
        // Wait for chat to open, type into the message field, and tap Send
        if (message != null && !message.isEmpty()) {
            nosleep(2500);
            AccessibilityNodeInfo ed = findEditable(root());
            if (ed != null) {
                ed.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                android.os.Bundle b = new android.os.Bundle(); b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, message);
                ed.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b); nosleep(500);
                List<AccessibilityNodeInfo> send = findAll(root(), "Send");
                if (send.isEmpty()) send = findAll(root(), "send");
                if (!send.isEmpty()) send.get(0).performAction(AccessibilityNodeInfo.ACTION_CLICK);
            } else {
                // fallback: try send button by view id
                AccessibilityNodeInfo s = findByViewId(root(), "com.whatsapp:id/send"); if (s != null) s.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        }
    }

    private CharSequence readScreen() {
        StringBuilder sb = new StringBuilder(); collect(root(), sb); return sb.toString();
    }
    private void collect(AccessibilityNodeInfo n, StringBuilder sb) {
        if (n == null) return;
        if (n.getText() != null) sb.append(n.getText()).append(' ');
        for (int i = 0; i < n.getChildCount(); i++) collect(n.getChild(i), sb);
    }
}
