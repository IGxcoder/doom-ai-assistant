package com.doom.assistant;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Maps common app names in English/Hindi/Hinglish to Android package names. */
public class AppResolver {
    private static final Map<String, String> MAP = new HashMap<>();
    static {
        MAP.put("youtube", "com.google.android.youtube"); MAP.put("yt", "com.google.android.youtube");
        MAP.put("whatsapp", "com.whatsapp"); MAP.put("wa", "com.whatsapp");
        MAP.put("instagram", "com.instagram.android"); MAP.put("insta", "com.instagram.android");
        MAP.put("facebook", "com.facebook.katana"); MAP.put("fb", "com.facebook.katana");
        MAP.put("chrome", "com.android.chrome"); MAP.put("browser", "com.android.chrome");
        MAP.put("gmail", "com.google.android.gm"); MAP.put("mail", "com.google.android.gm");
        MAP.put("maps", "com.google.android.apps.maps"); MAP.put("google maps", "com.google.android.apps.maps");
        MAP.put("spotify", "com.spotify.music"); MAP.put("play store", "com.android.vending"); MAP.put("playstore", "com.android.vending");
        MAP.put("camera", "com.android.camera2"); MAP.put("phone", "com.android.dialer"); MAP.put("dialer", "com.google.android.dialer");
        MAP.put("messages", "com.google.android.apps.messaging"); MAP.put("sms", "com.google.android.apps.messaging");
        MAP.put("settings", "com.android.settings"); MAP.put("calculator", "com.google.android.calculator");
        MAP.put("telegram", "org.telegram.messenger"); MAP.put("snapchat", "com.snapchat.android");
        MAP.put("twitter", "com.twitter.android"); MAP.put("x", "com.twitter.android");
        MAP.put("linkedin", "com.linkedin.android"); MAP.put("github", "com.github.android");
        MAP.put("chatgpt", "com.openai.chatgpt"); MAP.put("netflix", "com.netflix.mediaclient");
        MAP.put("paytm", "net.one97.paytm"); MAP.put("phonepe", "com.phonepe.app"); MAP.put("gpay", "com.google.android.apps.nbu.paisa.user");
        MAP.put("google pay", "com.google.android.apps.nbu.paisa.user"); MAP.put("meet", "com.google.android.apps.tachyon");
        MAP.put("zoom", "us.zoom.videomeetings"); MAP.put("drive", "com.google.android.apps.docs");
        MAP.put("photos", "com.google.android.apps.photos"); MAP.put("clock", "com.google.android.deskclock");
        MAP.put("alarm", "com.google.android.deskclock"); MAP.put("calendar", "com.google.android.calendar");
        MAP.put("keep", "com.google.android.keep"); MAP.put("truecaller", "com.truecaller");
        MAP.put("shareit", "com.lenovo.anyshare.gps"); MAP.put("file manager", "com.google.android.apps.nbu.files");
        MAP.put("files", "com.google.android.apps.nbu.files"); MAP.put("gemini", "com.google.android.apps.bard");
        MAP.put("doom", "com.doom.assistant");
    }

    public static String packageFor(String name) {
        if (name == null) return null; String k = name.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        if (MAP.containsKey(k)) return MAP.get(k);
        // partial match
        for (Map.Entry<String, String> e : MAP.entrySet()) if (k.contains(e.getKey()) || e.getKey().contains(k)) return e.getValue();
        if (k.contains("com.")) return k;
        return null;
    }

    public static Intent marketIntent(String query) {
        if (query == null || query.isEmpty()) return null;
        try { return new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(query))); } catch (Exception e) { return new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/search?q=" + Uri.encode(query))); }
    }

    /** Search installed apps (launcher activities) for a matching label — used when map misses. */
    public static String packageByLabel(Context c, String label) {
        if (label == null) return null;
        PackageManager pm = c.getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, 0);
        String q = label.toLowerCase(Locale.ROOT);
        for (ResolveInfo ri : apps) { String l = ri.loadLabel(pm).toString().toLowerCase(Locale.ROOT); if (l.equals(q) || l.contains(q)) return ri.activityInfo.packageName; }
        return null;
    }
}
