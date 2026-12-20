package com.doom.assistant;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/** DOOM's voice: OpenAI TTS mp3 from backend (deep voice) with device TTS fallback. Also reports speaking state. */
public class DoomVoice {
    public interface SpeakListener { void onSpeakStart(); void onSpeakEnd(); }
    private static MediaPlayer player;
    private static TextToSpeech tts; private static boolean ttsReady = false;
    /** When true, calls still answer but DOOM stays silent (privacy). */
    public static volatile boolean speakMuted = false;

    public static void initTts(Context c) {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(c.getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) { ttsReady = true; try { tts.setLanguage(new Locale("hi", "IN")); } catch (Exception e) { tts.setLanguage(Locale.ENGLISH); } tts.setPitch(0.45f); tts.setSpeechRate(0.92f); }
            });
        } catch (Exception ignored) {}
    }

    public static void stop() {
        try { if (player != null) { player.stop(); player.release(); player = null; } } catch (Exception ignored) {}
        try { if (tts != null) tts.stop(); } catch (Exception ignored) {}
    }

    /** Speak text: fetch OpenAI TTS mp3 from backend and play it; fallback to device TTS. */
    public static void speak(Context c, String text, SpeakListener l) {
        if (text == null || text.trim().isEmpty()) { if (l != null) { l.onSpeakStart(); l.onSpeakEnd(); } return; }
        stop();
        Context ctx = c != null ? c.getApplicationContext() : DoomApp.appCtx;
        if (ctx == null) { speakTts(null, text, l); return; }
        final Context appCtx = ctx;
        new Thread(() -> {
            try {
                JSONObject body = new JSONObject(); body.put("text", text);
                URL u = new URL(DoomApi.base(appCtx) + "/api/voice/tts");
                HttpURLConnection con = (HttpURLConnection) u.openConnection();
                con.setRequestMethod("POST"); con.setDoOutput(true); con.setConnectTimeout(10000); con.setReadTimeout(60000);
                con.setRequestProperty("Content-Type", "application/json"); String t = DoomApi.token(appCtx); if (!t.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + t);
                try (java.io.OutputStream os = con.getOutputStream()) { os.write(body.toString().getBytes("UTF-8")); }
                if (con.getResponseCode() == 200) {
                    File file = new File(appCtx.getCacheDir(), "doom_voice_" + System.currentTimeMillis() + ".mp3");
                    try (FileOutputStream fos = new FileOutputStream(file); java.io.InputStream is = con.getInputStream()) { byte[] buf = new byte[8192]; int n; while ((n = is.read(buf)) > 0) fos.write(buf, 0, n); }
                    new Handler(Looper.getMainLooper()).post(() -> {
                        try {
                            if (speakMuted) { if (l != null) { l.onSpeakStart(); l.onSpeakEnd(); } return; }
                            MediaPlayer mp = new MediaPlayer();
                            mp.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                            mp.setDataSource(file.getAbsolutePath()); mp.prepare();
                            mp.setOnCompletionListener(p -> { player = null; try { p.release(); } catch (Exception ignored) {} if (l != null) l.onSpeakEnd(); });
                            mp.start(); player = mp; if (l != null) l.onSpeakStart();
                        } catch (Exception e) { speakTts(ctx, text, l); }
                    });
                    return;
                }
            } catch (Exception ignored) {}
            new Handler(Looper.getMainLooper()).post(() -> speakTts(ctx, text, l));
        }).start();
    }

    private static void speakTts(Context ctx, String text, SpeakListener l) {
        try {
            if (tts == null && ctx != null) initTts(ctx);
            final TextToSpeech t = tts;
            if (t == null) { if (l != null) { l.onSpeakStart(); l.onSpeakEnd(); } return; }
            if (l != null) l.onSpeakStart();
            android.os.Bundle params = new android.os.Bundle();
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
            t.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                @Override public void onStart(String id) {}
                @Override public void onDone(String id) { if (l != null) new Handler(Looper.getMainLooper()).post(l::onSpeakEnd); }
                @Override public void onError(String id) { if (l != null) new Handler(Looper.getMainLooper()).post(l::onSpeakEnd); }
            });
            if (t.isSpeaking()) t.stop();
            t.speak(text, TextToSpeech.QUEUE_FLUSH, params, "doom_" + System.currentTimeMillis());
        } catch (Exception e) { if (l != null) { l.onSpeakStart(); l.onSpeakEnd(); } }
    }
}
