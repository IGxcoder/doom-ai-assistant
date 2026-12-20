package com.doom.assistant;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONObject;

/**
 * Reads incoming notifications (WhatsApp, Gmail, SMS, etc.) and:
 *  - posts them to the backend "device messages" so the web dashboard sees them
 *  - if DOOM auto-reply is enabled and a messaging notification arrives, can auto-answer via DOOM AI
 *  - if it is a "missed call", posts it as a message
 */
public class DoomNotificationListener extends NotificationListenerService {
    private static final String TAG = "DoomNotif";
    @Override public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || sbn.getPackageName().equals(getPackageName())) return;
            String pkg = sbn.getPackageName();
            Bundle ex = sbn.getNotification().extras;
            if (ex == null) return;
            String title = ex.getString(Notification.EXTRA_TITLE, "");
            CharSequence txt = ex.getCharSequence(Notification.EXTRA_TEXT);
            String text = txt == null ? "" : txt.toString();
            if (text.isEmpty() && ex.getCharSequence(Notification.EXTRA_BIG_TEXT) != null) text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT).toString();
            String category = sbn.getNotification().category;
            String app = "other";
            if (pkg.contains("whatsapp")) app = "whatsapp"; else if (pkg.contains("gm")) app = "gmail"; else if (pkg.contains("messaging") || pkg.contains("sms")) app = "sms"; else if (pkg.contains("dialer") || pkg.contains("telecom")) app = "missed";
            if (app.equals("other") && !"msg".equals(category)) return;
            // skip ongoing/foreground notifications of media apps
            if ((sbn.getNotification().flags & Notification.FLAG_ONGOING_EVENT) != 0 && !app.equals("whatsapp")) return;
            if (DoomApi.loggedIn(this)) {
                JSONObject body = new JSONObject(); body.put("text", "[" + app + "] " + title + ": " + text);
                DoomApi.post(this.getApplicationContext(), "/api/device/message", body, new DoomApi.Cb() { @Override public void ok(JSONObject b, String raw) {} @Override public void err(String msg) {} });
            }
            // Auto-reply for missed calls: if a missed call from X, offer to call back? handled by DoomCallService answer flow.
        } catch (Exception e) { Log.w(TAG, e.getMessage()); }
    }
}
