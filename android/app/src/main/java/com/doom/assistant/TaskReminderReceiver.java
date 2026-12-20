package com.doom.assistant;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * Pulls tasks + scheduled email applications from the backend and posts Android notifications
 * at the right time (works even when the app is closed thanks to the foreground service + alarms).
 * Also receives the broadcast when an alarm fires.
 */
public class TaskReminderReceiver extends BroadcastReceiver {
    private static final String PREFS = "doom_reminders";

    @Override public void onReceive(Context c, Intent i) {
        String title = i.getStringExtra("title"); String text = i.getStringExtra("text"); int id = i.getIntExtra("id", 0);
        if (title == null) { syncTasks(c); return; }
        Intent open = new Intent(c, MainActivity.class); open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(c, DoomApp.CH_TASK).setSmallIcon(R.drawable.ic_doom).setContentTitle(title).setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(pi).setPriority(NotificationCompat.PRIORITY_HIGH).build();
        NotificationManager nm = c.getSystemService(NotificationManager.class); nm.notify(id, n);
        DoomVoice.speak(c, title + ". " + text, null);
    }

    /** Fetch tasks from backend and schedule notifications for those due soon (not yet notified). */
    public static void syncTasks(Context c) {
        if (!DoomApi.loggedIn(c)) return;
        DoomApi.get(c, "/api/tasks", new DoomApi.Cb() {
            @Override public void ok(JSONObject body, String raw) {
                try {
                    JSONArray arr = body != null ? body.optJSONArray("tasks") : null; if (arr == null && raw != null && raw.trim().startsWith("[")) arr = new JSONArray(raw);
                    if (arr == null) return;
                    Set<String> done = new HashSet<>(DoomApi.prefs(c).getStringSet(PREFS, new HashSet<>()));
                    AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject t = arr.getJSONObject(i); if (t.optBoolean("done")) continue;
                        long due = t.optLong("due", 0); String id = t.optString("id", "");
                        if (due > 0 && !done.contains(id)) {
                            long when = Math.max(System.currentTimeMillis() + 500, due);
                            if (when > System.currentTimeMillis() + 30L * 24 * 3600 * 1000) continue;
                            Intent bi = new Intent(c, TaskReminderReceiver.class); bi.putExtra("title", "DOOM Task Force"); bi.putExtra("text", t.optString("title", "Task")); bi.putExtra("id", Math.abs(id.hashCode()) % 100000 + 2000);
                            PendingIntent pi = PendingIntent.getBroadcast(c, Math.abs(id.hashCode()) % 100000, bi, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
                            else if (Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
                            else am.set(AlarmManager.RTC_WAKEUP, when, pi);
                            done.add(id);
                        }
                    }
                    DoomApi.prefs(c).edit().putStringSet(PREFS, done).apply();
                } catch (Exception ignored) {}
            }
            @Override public void err(String msg) {}
        });
    }
}
