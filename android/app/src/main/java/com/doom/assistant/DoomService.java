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
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (!alive) { startForegroundCompat(); alive = true; worker = new Thread(this::loop, "doom-loop"); worker.start(); }
        return START_STICKY;
    }

    private void startForegroundCompat() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, DoomApp.CH_SERVICE)
                .setSmallIcon(R.drawable.ic_doom).setContentTitle("DOOM is active")
                .setContentText("Connected to your personal AI — listening for commands")
                .setOngoing(true).setPriority(NotificationCompat.PRIORITY_LOW).setContentIntent(pi).build();
        if (Build.VERSION.SDK_INT >= 34) {
            int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            try { startForeground(NOTIF_ID, n, type); } catch (Exception e) { startForeground(NOTIF_ID, n); }
        } else startForeground(NOTIF_ID, n);
    }

    private void loop() {
        int tick = 0;
        while (alive) {
            try {
                if (!DoomApi.loggedIn(this)) { sleep(4000); continue; }
                String server = DoomApi.base(this), token = DoomApi.token(this);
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
        Intent i = new Intent(c, DoomService.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); } catch (Exception e) { Log.w(TAG, "start failed " + e.getMessage()); }
    }
    public static void stop(Context c) { c.stopService(new Intent(c, DoomService.class)); }

    @Override public void onDestroy() { alive = false; running = false; if (worker != null) worker.interrupt(); if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); super.onDestroy(); }
    @Override public void onTaskRemoved(Intent rootIntent) { super.onTaskRemoved(rootIntent); if (DoomApi.loggedIn(this)) start(this); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
