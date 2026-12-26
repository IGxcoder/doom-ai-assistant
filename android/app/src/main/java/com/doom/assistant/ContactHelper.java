package com.doom.assistant;

import android.content.Context;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.CallLog;
import android.provider.ContactsContract;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Finds a phone number from what the user actually said.
 *
 * Handles real-world phrasing like:
 * "Mummy" -> contact lookup
 * "High Court Jio" -> tries contact, then call log, then strips SIM word
 * ("Jio")
 * "Supreme Court Airtel number" -> same
 * "+91 98765 43210" / "9876543210" -> digits used directly
 */
public class ContactHelper {

    /** SIM / carrier words that are NOT part of a contact name. */
    private static final String[] SIM_WORDS = { "jio", "airtel", "vodafone", "vi", "bsnl", "idea", "jiofiber", "sim1",
            "sim2", "sim", "number", "no", "phone", "call", "ka", "ki", "ke", "wala", "wali" };

    // ---- auto-detect: contacts index refreshed by a ContentObserver on contacts changes ----
    private static final Map<String, String> INDEX = new HashMap<>();
    private static volatile boolean indexReady = false;
    private static ContentObserver observer;

    /** Call once at service/app start: watches the contacts DB for new numbers / renamed contacts. */
    public static void watchChanges(Context c) {
        if (observer != null || c == null) return;
        try {
            observer = new ContentObserver(new Handler(Looper.getMainLooper())) {
                @Override public void onChange(boolean selfChange) { rebuild(c.getApplicationContext()); }
                @Override public void onChange(boolean selfChange, Uri uri) { rebuild(c.getApplicationContext()); }
            };
            c.getContentResolver().registerContentObserver(ContactsContract.Contacts.CONTENT_URI, true, observer);
            rebuild(c.getApplicationContext());
        } catch (Exception ignored) {}
    }

    /** Rebuild the name -> number index from the contacts provider. */
    public static synchronized void rebuild(Context c) {
        try {
            Map<String, String> next = new HashMap<>();
            Cursor cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[] { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER },
                    null, null, null);
            if (cur != null) {
                while (cur.moveToNext()) {
                    String name = cur.getString(0), num = cur.getString(1);
                    if (name == null || num == null || num.trim().isEmpty()) continue;
                    String key = norm(name);
                    if (!key.isEmpty() && !next.containsKey(key)) next.put(key, num);
                }
                cur.close();
            }
            synchronized (INDEX) { INDEX.clear(); INDEX.putAll(next); indexReady = true; }
        } catch (Exception ignored) {}
    }

    private static String norm(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
    }

    /**
     * Look up phone number by contact name (case-insensitive, smart partial match).
     */
    public static String lookupNumber(Context c, String name) {
        if (name == null || name.trim().isEmpty())
            return null;
        String raw = name.trim();

        // 1) If the user literally said a phone number, use it.
        String digits = raw.replaceAll("[^0-9+]", "");
        if (digits.replace("+", "").length() >= 7)
            return digits;

        if (!indexReady) rebuild(c);
        List<String> variants = variants(raw);

        // 2) Live contacts query — catches a brand-new contact even before the observer fires.
        for (String q : variants) {
            String n = fromContacts(c, q);
            if (n != null) return n;
        }
        // 3) In-memory index (fast; includes recently renamed contacts).
        synchronized (INDEX) {
            for (String q : variants) {
                String nq = norm(q);
                if (nq.isEmpty()) continue;
                if (INDEX.containsKey(nq)) return INDEX.get(nq);
                for (Map.Entry<String, String> e : INDEX.entrySet()) if (e.getKey().contains(nq)) return e.getValue();
            }
        }
        // 4) Call log fallback — e.g. "High Court Jio" that you called before.
        for (String q : variants) {
            String n = fromCallLog(c, q);
            if (n != null) return n;
        }
        return null;
    }

    /**
     * Generate a few sensible search variants: full phrase, without SIM words,
     * longest token.
     */
    private static List<String> variants(String raw) {
        List<String> out = new ArrayList<>();
        out.add(raw);
        String lower = raw.toLowerCase();
        StringBuilder cleaned = new StringBuilder();
        for (String tok : lower.split("\\s+")) {
            boolean isSim = false;
            for (String s : SIM_WORDS)
                if (tok.equals(s)) {
                    isSim = true;
                    break;
                }
            if (!isSim)
                cleaned.append(tok).append(' ');
        }
        String c1 = cleaned.toString().trim();
        if (!c1.isEmpty() && !out.contains(c1))
            out.add(c1);

        // Keep only the longest word (e.g. "supreme court airtel" -> "supreme" then
        // "court")
        String[] parts = c1.split("\\s+");
        if (parts.length > 1) {
            java.util.Arrays.sort(parts, (a, b) -> Integer.compare(b.length(), a.length()));
            for (String p : parts)
                if (p.length() >= 3 && !out.contains(p))
                    out.add(p);
        }
        return out;
    }

    private static String fromContacts(Context c, String q) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[] { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                            ContactsContract.CommonDataKinds.Phone.NUMBER },
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?", new String[] { "%" + q + "%" },
                    null);
            return cur != null && cur.moveToFirst() ? cur.getString(1) : null;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (cur != null)
                cur.close();
        }
    }

    private static String fromCallLog(Context c, String q) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(CallLog.Calls.CONTENT_URI,
                    new String[] { CallLog.Calls.CACHED_NAME, CallLog.Calls.NUMBER },
                    CallLog.Calls.CACHED_NAME + " LIKE ?", new String[] { "%" + q + "%" },
                    CallLog.Calls.DATE + " DESC LIMIT 20");
            if (cur != null && cur.moveToFirst()) {
                do {
                    String num = cur.getString(1);
                    if (num != null && !num.trim().isEmpty())
                        return num;
                } while (cur.moveToNext());
            }
        } catch (Exception ignored) {
        } finally {
            if (cur != null)
                cur.close();
        }
        return null;
    }
}
