package com.doom.assistant;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.os.Build;

public class DoomApp extends Application {
    public static final String CH_SERVICE = "doom_service";
    public static final String CH_ALERTS = "doom_alerts";
    public static final String CH_CALL = "doom_call";
    public static final String CH_TASK = "doom_tasks";
    public static DoomApp appCtx;

    @Override public void onCreate() {
        super.onCreate(); appCtx = this;
        DoomVoice.initTts(this);
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel s = new NotificationChannel(CH_SERVICE, "DOOM Assistant Service", NotificationManager.IMPORTANCE_LOW);
        s.setDescription("Keeps DOOM connected to the cloud for voice commands and phone control"); s.setShowBadge(false);
        nm.createNotificationChannel(s);
        NotificationChannel a = new NotificationChannel(CH_ALERTS, "DOOM Alerts", NotificationManager.IMPORTANCE_HIGH);
        a.setDescription("Messages and alerts from DOOM");
        nm.createNotificationChannel(a);
        NotificationChannel c = new NotificationChannel(CH_CALL, "Incoming DOOM Call", NotificationManager.IMPORTANCE_HIGH);
        c.setDescription("Full screen JARVIS screen when a call arrives"); c.setBypassDnd(true);
        c.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        c.setSound(null, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
        nm.createNotificationChannel(c);
        NotificationChannel t = new NotificationChannel(CH_TASK, "Task Reminders", NotificationManager.IMPORTANCE_HIGH);
        t.setDescription("Task reminders from DOOM Task Force");
        nm.createNotificationChannel(t);
    }
}
