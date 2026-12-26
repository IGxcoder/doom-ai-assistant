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
        if (k.isEmpty()) return null;
        // exact match first (e.g. "youtube", "whatsapp", "play store")
        if (MAP.containsKey(k)) return MAP.get(k);
        // if the model sent a full package name like com.whatsapp / com.google.android.youtube
        if (k.startsWith("com.") && k.contains(".")) return k;
        // second pass: the spoken text may contain the app name, e.g. "open youtube app"
        // or "kholo youtube" — ONLY accept a map key of 4+ chars that appears as a whole word,
        // so short keys like "wa"/"yt"/"fb" don't match random words and "store" doesn't
        // hijack every phrase (that was making it open Play Store instead of the right app).
        String cleaned = k.replaceAll("\\b(open|kholo|khol|app|the|please|mera|mere|phone|on|my|launch|start|click)\\b", " ").replaceAll("\\s+", " ").trim();
        if (MAP.containsKey(cleaned)) return MAP.get(cleaned);
        String best = null; int bestLen = 0;
        for (Map.Entry<String, String> e : MAP.entrySet()) {
            String key = e.getKey();
            if (key.length() < 3) continue;
            boolean wordMatch = (" " + cleaned + " ").contains(" " + key + " ");
            if (wordMatch && key.length() > bestLen) { best = e.getValue(); bestLen = key.length(); }
        }
        if (best != null) return best;
        return null;
    }

    public static Intent marketIntent(String query) {
        if (query == null || query.isEmpty()) return null;
        try { return new Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(query))); } catch (Exception e) { return new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/search?q=" + Uri.encode(query))); }
    }

    /** Search installed apps (launcher activities) for a matching label — used when map misses. */
    public static String packageByLabel(Context c, String label) {
        if (label == null) return null;
        String q = label.trim().toLowerCase(Locale.ROOT);
        if (q.isEmpty()) return null;
        PackageManager pm = c.getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, 0);
        // Pass 1: exact label match (case-insensitive)
        for (ResolveInfo ri : apps) {
            String l = ri.loadLabel(pm).toString().toLowerCase(Locale.ROOT);
            if (l.equals(q)) return ri.activityInfo.packageName;
        }
        // Pass 2: label starts with the query (e.g. "youtube" -> "YouTube")
        for (ResolveInfo ri : apps) {
            String l = ri.loadLabel(pm).toString().toLowerCase(Locale.ROOT);
            if (l.startsWith(q)) return ri.activityInfo.packageName;
        }
        // Pass 3: contains — only for reasonably long queries (>= 4 chars) AND never when the
        // query is a generic "store" word (that matched the OEM store like "vivo App Store"
        // / "Play Store" instead of the intended app).
        if (q.length() >= 4 && !GENERIC.contains(q)) {
            for (ResolveInfo ri : apps) {
                String l = ri.loadLabel(pm).toString().toLowerCase(Locale.ROOT);
                if (l.contains(q)) return ri.activityInfo.packageName;
            }
        }
        return null;
    }

    /** Words that must never be used to fuzzy-match an app (they hit OEM/Play store labels). */
    private static final java.util.Set<String> GENERIC = new java.util.HashSet<>(java.util.Arrays.asList(
            "store", "app", "apps", "app store", "play store", "market", "google", "vivo", "oppo", "samsung"
    ));

    /** True if the query is a generic store word — the caller should ask the user, not open a store. */
    public static boolean isGenericStore(String query) {
        return query != null && GENERIC.contains(query.trim().toLowerCase(Locale.ROOT));
    }

    /** True if this package is an app store (Play Store / OEM store) — never a fallback target. */
    public static boolean isStorePackage(String pkg) {
        if (pkg == null) return false;
        String p = pkg.toLowerCase(Locale.ROOT);
        return p.equals("com.android.vending") || p.contains("appstore") || p.contains("vivo.clone") || p.contains("vivo.app")
                || p.contains("oppo.market") || p.contains("samsung.galaxystore") || p.contains("miui.store") || p.contains("xiaomi.market");
    }
}
