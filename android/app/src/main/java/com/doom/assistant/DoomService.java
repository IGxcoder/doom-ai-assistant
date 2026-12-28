package com.doom.assistant;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONObject;

/**
 * Always-on foreground service: polls the cloud backend for Accessibility commands queued by DOOM
 * (from the phone's own voice UI or the web dashboard), posts heartbeats, and runs periodic
 * checks (pending tasks, server messages). Survives the app being swiped away.
 */
public class DoomService extends Service {
    private static final String TAG = "DoomService";
    public static final int NOTIF_ID = 1001;
    public static volatile boolean running = false;
    private Thread worker; private volatile boolean alive = false;
    private PowerManager.WakeLock wakeLock;

    @Override public void onCreate() {
        super.onCreate(); running = true;
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DOOM::service");
        wakeLock.acquire();
        // Auto-detect new numbers / renamed contacts even when the activity is not open.
        try { ContactHelper.watchChanges(this); } catch (Exception ignored) {}
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (!alive) { startForegroundCompat(); alive = true; running = true; worker = new Thread(this::loop, "doom-loop"); worker.start(); }
        try { DoomKeepAlive.schedule(this); } catch (Exception ignored) {}
        // STICKY: Android restarts the service with null intent after killing it for memory.
        return START_STICKY;
    }

    private void startForegroundCompat() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        boolean listening = DoomApi.prefs(this).getBoolean("always_listen", false);
        Notification n = new NotificationCompat.Builder(this, DoomApp.CH_SERVICE)
                .setSmallIcon(R.drawable.ic_doom).setContentTitle("DOOM is active")
                .setContentText(listening ? "Always listening — bolo 'Doom ...'" : "Connected to your personal AI — listening for commands")
                .setOngoing(true).setPriority(NotificationCompat.PRIORITY_LOW).setContentIntent(pi).build();
        if (Build.VERSION.SDK_INT >= 34) {
            int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (listening) {
                type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                try {
                    // Android 14 requires the microphone FGS while it is in use, but the
                    // microphone-only start happens on Android 14+ from a background context.
                    startForeground(NOTIF_ID, n, type);
                } catch (Exception e) { startForeground(NOTIF_ID, n); }
            } else startForeground(NOTIF_ID, n, type);
        } else startForeground(NOTIF_ID, n);
    }

    private void loop() {
        int tick = 0;
        boolean listenerOn = false;
        while (alive) {
            try {
                if (!DoomApi.loggedIn(this)) { sleep(4000); continue; }
                String server = DoomApi.base(this), token = DoomApi.token(this);
                // Always-listening: start/stop the background speech recognizer based on the pref.
                boolean payment = DoomApi.prefs(this).getBoolean("payment_mode", false);
                boolean wantListen = !payment && DoomApi.prefs(this).getBoolean("always_listen", false);
                if (wantListen && !listenerOn) { listenerOn = true; DoomListener.start(this); }
                else if ((!wantListen || payment) && listenerOn) { listenerOn = false; DoomListener.stop(); }
                if (!payment) { if (!DoomOverlay.isVisible()) DoomOverlay.show(this); } else DoomOverlay.hide(this);
                // heartbeat
                JSONObject ping = new JSONObject(); ping.put("battery", DeviceState.battery(this)); ping.put("charging", DeviceState.charging(this));
                DoomApi.sync(server, token, "POST", "/api/device/ping", ping, 10000);
                // commands
                JSONObject r = DoomApi.sync(server, token, "GET", "/api/ae/next", null, 15000);
                JSONObject j = r.optJSONObject("_json");
                if (j != null && j.optJSONObject("command") != null) {
                    JSONObject cmd = j.getJSONObject("command");
                    String id = cmd.optString("id"); JSONObject args = cmd.optJSONObject("args");
                    JSONObject result = DoomAccessibilityService.instance != null ? DoomAccessibilityService.instance.execute(args) : new JSONObject().put("ok", false).put("error", "Accessibility service not enabled");
                    JSONObject ack = new JSONObject(); ack.put("id", id); ack.put("result", result);
                    DoomApi.sync(server, token, "POST", "/api/ae/ack", ack, 10000);
                    Log.i(TAG, "executed " + args + " -> " + result);
                }
                if (tick % 10 == 0) TaskReminderReceiver.syncTasks(this); // every ~20s check server tasks for new reminders
                tick++;
            } catch (Exception e) { Log.w(TAG, "loop error " + e.getMessage()); }
            sleep(2000);
        }
    }

    private void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }

    public static void start(Context c) {
        DoomApi.prefs(c).edit().putBoolean("service_on", true).apply();
        Intent i = new Intent(c, DoomService.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); } catch (Exception e) { Log.w(TAG, "start failed " + e.getMessage()); }
    }
    public static void stop(Context c) { DoomApi.prefs(c).edit().putBoolean("service_on", false).apply(); DoomKeepAlive.cancel(c); c.stopService(new Intent(c, DoomService.class)); }

    @Override public void onDestroy() {
        alive = false; running = false; DoomListener.stop();
        if (worker != null) worker.interrupt();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
        // If the user did NOT turn the service off (it was killed by the OS/OEM), ask Android
        // to bring it back. The periodic WorkManager job is the real safety net for 24x7.
        if (DoomApi.loggedIn(this) && DoomApi.prefs(this).getBoolean("service_on", true)) {
            try { DoomService.start(getApplicationContext()); } catch (Exception ignored) {}
        }
    }
    @Override public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        if (DoomApi.loggedIn(this) && DoomApi.prefs(this).getBoolean("service_on", true)) start(this);
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
