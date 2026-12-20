package com.doom.assistant;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Tiny HTTP client for the DOOM backend. No third-party deps. */
public class DoomApi {
    private static final Handler main = new Handler(Looper.getMainLooper());

    public static SharedPreferences prefs(Context c) { return c.getSharedPreferences("doom", Context.MODE_PRIVATE); }
    public static String base(Context c) { String b = prefs(c).getString("server", ""); if (b.isEmpty()) b = BuildConfig.DEFAULT_SERVER; return b.endsWith("/") ? b.substring(0, b.length() - 1) : b; }
    public static String token(Context c) { return prefs(c).getString("token", ""); }
    public static boolean loggedIn(Context c) { return !token(c).isEmpty(); }
    public static void logout(Context c) { prefs(c).edit().remove("token").apply(); }

    public interface Cb { void ok(JSONObject body, String raw); void err(String msg); }
    public interface RawCb { void ok(byte[] data); void err(String msg); }

    public static void get(Context c, String path, Cb cb) { request(c, "GET", path, null, cb); }
    public static void post(Context c, String path, JSONObject body, Cb cb) { request(c, "POST", path, body, cb); }

    public static void request(Context c, String method, String path, JSONObject body, Cb cb) {
        new Thread(() -> {
            try {
                URL url = new URL(base(c) + path);
                HttpURLConnection con = (HttpURLConnection) url.openConnection();
                con.setRequestMethod(method);
                con.setConnectTimeout(20000); con.setReadTimeout(90000);
                con.setRequestProperty("Accept", "application/json");
                String t = token(c); if (!t.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + t);
                if (body != null) { con.setDoOutput(true); con.setRequestProperty("Content-Type", "application/json"); try (OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); } }
                int code = con.getResponseCode();
                InputStream is = code >= 400 ? con.getErrorStream() : con.getInputStream();
                String raw = is == null ? "" : readAll(is);
                JSONObject json = null; try { json = new JSONObject(raw); } catch (Exception ignored) {}
                final JSONObject fjson = json;
                if (code >= 200 && code < 300) main.post(() -> cb.ok(fjson, raw));
                else { String msg = fjson != null && fjson.has("error") ? fjson.optString("error") : ("HTTP " + code + " " + raw); main.post(() -> cb.err(msg)); if (code == 401) { prefs(c).edit().remove("token").apply(); } }
            } catch (Exception e) { main.post(() -> cb.err(e.getClass().getSimpleName() + ": " + e.getMessage())); }
        }).start();
    }

    /** Raw download (e.g. TTS mp3 bytes) */
    public static void postRaw(Context c, String path, JSONObject body, RawCb cb) {
        new Thread(() -> {
            try {
                URL url = new URL(base(c) + path);
                HttpURLConnection con = (HttpURLConnection) url.openConnection();
                con.setRequestMethod("POST"); con.setConnectTimeout(15000); con.setReadTimeout(90000);
                con.setDoOutput(true); con.setRequestProperty("Content-Type", "application/json");
                String t = token(c); if (!t.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + t);
                try (OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
                int code = con.getResponseCode();
                if (code >= 200 && code < 300) { byte[] data = readBytes(con.getInputStream()); main.post(() -> cb.ok(data)); }
                else { String raw = con.getErrorStream() == null ? "" : readAll(con.getErrorStream()); main.post(() -> cb.err("TTS " + code + ": " + raw)); }
            } catch (Exception e) { main.post(() -> cb.err(e.getMessage())); }
        }).start();
    }

    /** Fire-and-forget async call from background thread */
    public static JSONObject sync(String server, String token, String method, String path, JSONObject body, int timeout) {
        try {
            HttpURLConnection con = (HttpURLConnection) new URL(server + path).openConnection();
            con.setRequestMethod(method); con.setConnectTimeout(8000); con.setReadTimeout(timeout);
            con.setRequestProperty("Content-Type", "application/json"); con.setRequestProperty("Accept", "application/json");
            if (token != null && !token.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) { con.setDoOutput(true); try (OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); } }
            int code = con.getResponseCode();
            InputStream is = code >= 400 ? con.getErrorStream() : con.getInputStream();
            String raw = is == null ? "" : readAll(is);
            JSONObject j = new JSONObject(); j.put("_code", code); j.put("_raw", raw);
            try { j.put("_json", new JSONObject(raw)); } catch (Exception ignored) {}
            return j;
        } catch (Exception e) { try { return new JSONObject().put("_error", e.getMessage()); } catch (Exception ex) { return new JSONObject(); } }
    }

    private static String readAll(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder(); try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) { String l; while ((l = br.readLine()) != null) sb.append(l).append('\n'); } return sb.toString();
    }
    private static byte[] readBytes(InputStream is) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n; while ((n = is.read(buf)) > 0) bos.write(buf, 0, n); return bos.toByteArray();
    }
    public static String enc(String s) { return Uri.encode(s == null ? "" : s); }
}
