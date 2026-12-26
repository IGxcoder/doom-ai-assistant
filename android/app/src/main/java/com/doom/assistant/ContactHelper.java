package com.doom.assistant;

import android.content.Context;
import android.database.Cursor;
import android.provider.CallLog;
import android.provider.ContactsContract;

import java.util.ArrayList;
import java.util.List;

/**
 * Finds a phone number from what the user actually said.
 *
 * Handles real-world phrasing like:
 *   "Mummy"                          -> contact lookup
 *   "High Court Jio"                 -> tries contact, then call log, then strips SIM word ("Jio")
 *   "Supreme Court Airtel number"    -> same
 *   "+91 98765 43210" / "9876543210" -> digits used directly
 */
public class ContactHelper {

    /** SIM / carrier words that are NOT part of a contact name. */
    private static final String[] SIM_WORDS = {"jio", "airtel", "vodafone", "vi", "bsnl", "idea", "jiofiber", "sim1", "sim2", "sim", "number", "no", "phone", "call", "ka", "ki", "ke", "wala", "wali"};

    /** Look up phone number by contact name (case-insensitive, smart partial match). */
    public static String lookupNumber(Context c, String name) {
        if (name == null || name.trim().isEmpty()) return null;
        String raw = name.trim();

        // 1) If the user literally dict/modelled a phone number, use it.
        String digits = raw.replaceAll("[^0-9+]", "");
        if (digits.replace("+", "").length() >= 7) return digits;

        List<String> variants = variants(raw);
        for (String q : variants) {
            String n = fromContacts(c, q);
            if (n != null) return n;
        }
        // 2) Fall back to recent call log — e.g. "High Court Jio" that you called before.
        for (String q : variants) {
            String n = fromCallLog(c, q);
            if (n != null) return n;
        }
        return null;
    }

    /** Generate a few sensible search variants: full phrase, without SIM words, longest token. */
    private static List<String> variants(String raw) {
        List<String> out = new ArrayList<>();
        out.add(raw);
        String lower = raw.toLowerCase();
        StringBuilder cleaned = new StringBuilder();
        for (String tok : lower.split("\\s+")) {
            boolean isSim = false;
            for (String s : SIM_WORDS) if (tok.equals(s)) { isSim = true; break; }
            if (!isSim) cleaned.append(tok).append(' ');
        }
        String c1 = cleaned.toString().trim();
        if (!c1.isEmpty() && !out.contains(c1)) out.add(c1);

        // Keep only the longest word (e.g. "supreme court airtel" -> "supreme" then "court")
        String[] parts = c1.split("\\s+");
        if (parts.length > 1) {
            java.util.Arrays.sort(parts, (a, b) -> Integer.compare(b.length(), a.length()));
            for (String p : parts) if (p.length() >= 3 && !out.contains(p)) out.add(p);
        }
        return out;
    }

    private static String fromContacts(Context c, String q) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?", new String[]{"%" + q + "%"}, null);
            return cur != null && cur.moveToFirst() ? cur.getString(1) : null;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (cur != null) cur.close();
        }
    }

    private static String fromCallLog(Context c, String q) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(CallLog.Calls.CONTENT_URI,
                    new String[]{CallLog.Calls.CACHED_NAME, CallLog.Calls.NUMBER},
                    CallLog.Calls.CACHED_NAME + " LIKE ?", new String[]{"%" + q + "%"},
                    CallLog.Calls.DATE + " DESC LIMIT 20");
            if (cur != null && cur.moveToFirst()) {
                do {
                    String num = cur.getString(1);
                    if (num != null && !num.trim().isEmpty()) return num;
                } while (cur.moveToNext());
            }
        } catch (Exception ignored) {
        } finally {
            if (cur != null) cur.close();
        }
        return null;
    }
}
