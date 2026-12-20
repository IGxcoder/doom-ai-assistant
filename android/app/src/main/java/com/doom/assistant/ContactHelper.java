package com.doom.assistant;

import android.content.Context;
import android.database.Cursor;
import android.provider.ContactsContract;

public class ContactHelper {
    /** Look up phone number by contact name (case-insensitive, partial match). */
    public static String lookupNumber(Context c, String name) {
        if (name == null || name.trim().isEmpty()) return null;
        String q = name.trim();
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?", new String[]{"%" + q + "%"}, null);
            if (cur != null && cur.moveToFirst()) return cur.getString(1);
        } catch (Exception ignored) {
        } finally { if (cur != null) cur.close(); }
        return null;
    }
}
