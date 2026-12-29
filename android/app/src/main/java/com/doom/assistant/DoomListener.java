package com.doom.assistant;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Background "always listening" engine.
 *
 * Flow (after the new "wake → reply → open mic" behaviour):
 * 1. WAKE MODE — listening in the background, mic stays on ONE continuous
 * session
 * (Android 13+ segmented session; older devices use a quiet restart loop).
 * The user says "Doom" (or "Jarvis").
 * 2. DOOM replies "Haan, Master?" (voice) and OPENS THE MIC for the command.
 * 3. COMMAND MODE — mic is open: it waits until the user finishes speaking
 * (silence
 * timeout 3.5 s), sends the whole command to the backend, speaks the reply
 * and runs the phone action.
 * 4. Back to WAKE MODE — mic keeps listening only for the wake word.
 *
 * The mic is NOT toggled on every utterance any more: one continuous
 * recognition session
 * stays alive; only a short pause happens while DOOM itself is speaking (echo
 * protection).
 */
public class DoomListener {
    private static final String TAG = "DoomListener";
    private static final String[] WAKE_WORDS = {
            "doom", "dum", "jarvis", "जार्विस", "डूम",
            "hey doom", "हे डूम", "hey jarvis", "हे जार्विस", "hey dum"
    };
    /** Android 13+ on-device keyphrase recognition ("hey doom") — battery-friendly wake. */
    private static final String KEYPHRASE = "hey doom";
    private static final long RESTART_DELAY_MS = 1500;
    private static final long AFTER_SPEAK_RESUME_MS = 900;
    private static final long AWAIT_COMMAND_TIMEOUT_MS = 14000;

    private static volatile boolean running = false;
    private static volatile boolean busy = false; // processing a command or speaking
    private static SpeechRecognizer recognizer;
    private static Handler main;
    private static Context appCtx;

    /**
     * true = we are in WAKE mode (waiting for "Doom"); false = command mode (mic
     * open).
     */
    private static volatile boolean awaitingWake = true;
    /**
     * true while a one-shot listen (volume key) is active — accepts speech without
     * the wake word.
     */
    private static volatile boolean oneShot = false;
    /** true once the user started speaking in the current session. */
    private static volatile boolean userSpoke = false;
    /** set while a segmented (continuous) session is active on Android 13+. */
    private static volatile boolean segmented = false;
    private static Runnable awaitTimeout;
    /** After a one-shot command the listener must NOT stay on (mic must be completely off). */
    private static volatile boolean oneShotMode = false;

    public static boolean isRunning() {
        return running;
    }

    public static boolean isMicOpen() {
        return !awaitingWake;
    }

    // ------------------------------------------------------------------ control
    // API

    public static synchronized void start(Context c) {
        if (running)
            return;
        appCtx = c.getApplicationContext();
        main = new Handler(Looper.getMainLooper());
        if (!hasPermission(appCtx)) {
            Log.w(TAG, "RECORD_AUDIO permission missing — cannot start listening");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(appCtx)) {
            Log.w(TAG, "Speech recognition not available on this device");
            return;
        }
        running = true;
        oneShot = false;
        awaitingWake = true;
        userSpoke = false;
        main.post(DoomListener::createAndListen);
        Log.i(TAG, "background listener started");
    }

    public static synchronized void stop() {
        running = false;
        segmented = false;
        oneShot = false;
        awaitingWake = true;
        if (main == null)
            return;
        main.post(() -> {
            try {
                if (recognizer != null) {
                    recognizer.stopListening();
                    recognizer.destroy();
                }
            } catch (Exception ignored) {
            }
            recognizer = null;
        });
        Log.i(TAG, "background listener stopped");
    }

    /**
     * Called when the volume-key wake fires while Always Listening is already
     * running.
     */
    public static void wakeNow(Context c) {
        if (!running) {
            listenOnce(c);
            return;
        }
        appCtx = c.getApplicationContext();
        if (main == null)
            main = new Handler(Looper.getMainLooper());
        oneShot = true;
        awaitingWake = false;
        busy = false;
        userSpoke = false;
        main.post(() -> {
            try {
                if (recognizer != null)
                    recognizer.cancel();
            } catch (Exception ignored) {
            }
            safeStartListening();
        });
    }

    /** One-shot listen (volume keys) — works even when Always Listening is OFF. */
    public static synchronized void listenOnce(Context c) {
        appCtx = c.getApplicationContext();
        if (main == null)
            main = new Handler(Looper.getMainLooper());
        if (!hasPermission(appCtx)) {
            Log.w(TAG, "RECORD_AUDIO permission missing");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(appCtx)) {
            Log.w(TAG, "Speech recognition not available");
            return;
        }
        // gesture-triggered: open mic for one command, then close it (oneShotMode)
        oneShot = true;
        oneShotMode = true;
        awaitingWake = false;
        busy = false;
        userSpoke = false;
        running = true;
        main.post(DoomListener::createAndListen);
        Log.i(TAG, "one-shot listen started (gesture/volume key)");
    }

    /** Stop immediately (mic closes) — called after a one-shot command completes. */
    public static synchronized void stopOneShot() {
        oneShot = false;
        oneShotMode = false;
        userSpoke = false;
        if (main != null) {
            main.post(() -> {
                try { if (recognizer != null) { recognizer.stopListening(); recognizer.destroy(); } } catch (Exception ignored) {}
                recognizer = null;
            });
        }
        running = false;
        awaitingWake = true;
        segmented = false;
        Log.i(TAG, "one-shot listen ended — mic closed");
    }

    /** Pause while DOOM is speaking so the mic does not hear itself. */
    public static void pauseForSpeaking() {
        busy = true;
        userSpoke = false;
        if (main != null)
            main.postDelayed(() -> {
                busy = false;
                if (running) {
                    if (segmented)
                        safeStartListening(); // segmented sessions resume by themselves
                    else
                        safeStartListening();
                }
            }, AFTER_SPEAK_RESUME_MS);
    }

    // ------------------------------------------------------------------ recognizer

    private static boolean hasPermission(Context c) {
        return Build.VERSION.SDK_INT < 23
                || c.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private static void createAndListen() {
        if (!running)
            return;
        try {
            if (recognizer != null) {
                try {
                    recognizer.destroy();
                } catch (Exception ignored) {
                }
                recognizer = null;
            }
            recognizer = SpeechRecognizer.createSpeechRecognizer(appCtx);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                }

                @Override
                public void onBeginningOfSpeech() {
                    userSpoke = true;
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                }

                @Override
                public void onEndOfSpeech() {
                }

                @Override
                public void onError(int error) {
                    // 7 = NO_MATCH, 6 = SPEECH_TIMEOUT, 5 = CLIENT, 8 = RECOGNIZER_BUSY, 9 =
                    // PERMISSION
                    // While waiting for the wake word or a command, silence timeouts should not end
                    // the session — keep listening until the user actually speaks.
                    if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        if (awaitingWake || oneShot || !userSpoke) {
                            scheduleRestart(RESTART_DELAY_MS);
                            return;
                        }
                    }
                    if (oneShot && userSpoke) {
                        endOneShot();
                        return;
                    }
                    scheduleRestart(RESTART_DELAY_MS);
                }

                @Override
                public void onResults(Bundle results) {
                    ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                    handleHeard(text);
                    // In segmented (continuous) mode the session keeps going on its own.
                    if (!segmented)
                        scheduleRestart(RESTART_DELAY_MS);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                    if (text != null && !text.trim().isEmpty())
                        userSpoke = true;
                    // Wake word can arrive in partial results — react immediately.
                    if (text != null && !text.isEmpty() && awaitingWake && !busy && wakeIndex(text) >= 0) {
                        Log.i(TAG, "wake word in partial: " + text);
                    }
                }

                @Override
                public void onSegmentResults(Bundle results) {
                    // Android 13+ segmented session: each segment is a complete utterance.
                    if (results != null) {
                        ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                        handleHeard(text);
                    }
                }

                @Override
                public void onEndOfSegmentedSession() {
                    segmented = false;
                    scheduleRestart(RESTART_DELAY_MS);
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                }
            });
            safeStartListening();
        } catch (Exception e) {
            Log.w(TAG, "create failed: " + e.getMessage());
            scheduleRestart(1500);
        }
    }

    private static void safeStartListening() {
        if (!running || busy || recognizer == null)
            return;
        // Android 13+ & wake mode: try the on-device keyphrase recognizer ("hey doom") — fewer
        // mic restarts. If it fails, fall through to the normal request.
        if (Build.VERSION.SDK_INT >= 33 && awaitingWake && !oneShot) {
            if (startKeyphraseListening()) return;
        }
        try {
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-IN");
            i.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            // Give the user plenty of time to finish a full command (e.g. "call High Court
            // Jio number")
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3500L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 3000L);
            // Android 13+: one continuous segmented session — the mic is opened once and
            // stays
            // open, so the recognizer no longer toggles the microphone for every utterance.
            if (Build.VERSION.SDK_INT >= 33) {
                i.putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION,
                        RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS);
                segmented = true;
            } else {
                segmented = false;
            }
            recognizer.startListening(i);
        } catch (Exception e) {
            Log.w(TAG, "startListening failed: " + e.getMessage());
            scheduleRestart(1500);
        }
    }

    /**
     * Android 13+ keyphrase mode: listens for "hey doom" with the system's on-device
     * recognizer (battery-friendly, fewer restarts, mic not toggled every utterance).
     * Falls back to normal recognition if the device/engine doesn't support it.
     */
    private static boolean startKeyphraseListening() {
        if (Build.VERSION.SDK_INT < 33 || recognizer == null) return false;
        try {
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            i.putExtra("android.speech.extra.KEYPHRASE", KEYPHRASE);
            recognizer.startListening(i);
            return true;
        } catch (Exception e) {
            Log.w(TAG, "keyphrase listen failed: " + e.getMessage());
            return false;
        }
    }

    private static void scheduleRestart(long delay) {
        if (main == null)
            return;
        main.postDelayed(() -> {
            if (!running)
                return;
            if (busy) {
                scheduleRestart(600);
                return;
            }
            if (recognizer == null)
                createAndListen();
            else
                safeStartListening();
        }, delay);
    }

    private static int wakeIndex(String text) {
        String t = text.toLowerCase(Locale.ROOT);
        int best = -1;
        for (String w : WAKE_WORDS) {
            int idx = t.indexOf(w);
            if (idx >= 0 && (best < 0 || idx < best))
                best = idx;
        }
        return best;
    }

    // ------------------------------------------------------------------ handling

    /** Called with every final recognition result. */
    private static void handleHeard(String rawText) {
        if (rawText == null)
            return;
        final String text = rawText.trim();
        if (text.isEmpty())
            return;

        // One-shot (volume key): accept the full spoken text as the command — no wake
        // word needed.
        if (oneShot) {
            String cmd = text;
            int wi0 = wakeIndex(text);
            if (wi0 >= 0) {
                String lower0 = text.toLowerCase(Locale.ROOT);
                int start0 = wi0;
                for (String w : WAKE_WORDS)
                    if (lower0.startsWith(w, start0)) {
                        start0 += w.length();
                        break;
                    }
                cmd = text.substring(Math.min(start0, text.length())).replaceAll("^[,\\s]+", "").trim();
            }
            if (cmd.isEmpty()) {
                userSpoke = false;
                return;
            }
            Log.i(TAG, "one-shot command heard: " + cmd);
            endOneShot();
            busy = true;
            sendToBackend(cmd);
            return;
        }

        int wi = wakeIndex(text);
        String command = null;
        if (wi >= 0) {
            int start = wi;
            String lower = text.toLowerCase(Locale.ROOT);
            for (String w : WAKE_WORDS) {
                if (lower.startsWith(w, start)) {
                    start += w.length();
                    break;
                }
            }
            command = text.substring(Math.min(start, text.length())).replaceAll("^[,\\s]+", "").trim();
            awaitingWake = false;
            if (command.isEmpty()) {
                // ---------- WAKE WORD ONLY: DOOM replies and opens the mic for the command
                // ----------
                Log.i(TAG, "wake word only — replying and opening mic");
                if (awaitTimeout != null)
                    main.removeCallbacks(awaitTimeout);
                awaitTimeout = () -> {
                    awaitingWake = true;
                    Log.i(TAG, "command timeout — back to wake mode");
                };
                main.postDelayed(awaitTimeout, AWAIT_COMMAND_TIMEOUT_MS);
                userSpoke = false;
                busy = true;
                DoomVoice.speak(appCtx, "Haan, Master?", new DoomVoice.SpeakListener() {
                    @Override
                    public void onSpeakStart() {
                    }

                    @Override
                    public void onSpeakEnd() {
                        busy = false;
                        if (running)
                            safeStartListening();
                    }
                });
                return;
            }
        } else if (!awaitingWake) {
            // We already heard the wake word (previous utterance) — treat this as the
            // command
            command = text;
        } else {
            return; // no wake word, ignore chatter
        }

        if (awaitTimeout != null)
            main.removeCallbacks(awaitTimeout);
        awaitingWake = true;
        if (command == null || command.isEmpty())
            return;
        Log.i(TAG, "command heard: " + command);
        busy = true;
        sendToBackend(command);
    }

    /**
     * Finish a one-shot listen session. In one-shot (gesture) mode the mic is closed right
     * after the command is sent, so the microphone is not left on in the background.
     */
    private static void endOneShot() {
        oneShot = false;
        userSpoke = false;
        if (oneShotMode) {
            // Close the mic after the backend reply is spoken (handled in sendToBackend).
            if (main != null) main.postDelayed(() -> { if (!busy) stopOneShot(); }, 200);
        }
    }

    private static void sendToBackend(String command) {
        new Thread(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("message", command);
                body.put("conversationId", "voice_bg");
                JSONObject ctx = new JSONObject();
                ctx.put("battery", DeviceState.battery(appCtx));
                ctx.put("charging", DeviceState.charging(appCtx));
                ctx.put("time", new java.text.SimpleDateFormat("EEE, d MMM yyyy h:mm a", Locale.US)
                        .format(new java.util.Date()));
                ctx.put("source", "background_listener");
                body.put("context", ctx);

                String server = DoomApi.base(appCtx), token = DoomApi.token(appCtx);
                JSONObject r = DoomApi.sync(server, token, "POST", "/api/chat", body, 60000);
                JSONObject j = r.optJSONObject("_json");
                if (j == null) {
                    Log.w(TAG, "chat failed: " + r.optString("_raw", r.optString("_error", "")));
                    busy = false;
                    return;
                }

                String reply = j.optString("reply", "");
                if (reply != null && !reply.isEmpty()) {
                    if (!oneShotMode) pauseForSpeaking();
                    DoomVoice.speak(appCtx, reply, null);
                }
                org.json.JSONArray actions = j.optJSONArray("tool");
                if (actions == null)
                    actions = j.optJSONArray("actions");
                if (actions != null) {
                    DoomAccessibilityService svc = DoomAccessibilityService.instance;
                    if (svc != null) {
                        for (int i = 0; i < actions.length(); i++) {
                            JSONObject args = actions.optJSONObject(i);
                            if (args != null) {
                                JSONObject res = svc.execute(args);
                                Log.i(TAG, "executed " + args + " -> " + res);
                            }
                        }
                    } else {
                        Log.w(TAG, "Accessibility service not enabled — action skipped");
                        notifyUser("DOOM", "Accessibility Agent enable karo — command execute nahi ho paya.");
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "send failed: " + e.getMessage());
            } finally {
                busy = false;
                if (oneShotMode) main.postDelayed(() -> { if (!busy) stopOneShot(); }, 2500);
            }
        }).start();
    }

    private static void notifyUser(String title, String text) {
        try {
            if (Build.VERSION.SDK_INT >= 33 && appCtx.checkSelfPermission(
                    android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                return;
            android.app.NotificationManager nm = appCtx.getSystemService(android.app.NotificationManager.class);
            androidx.core.app.NotificationCompat.Builder b = new androidx.core.app.NotificationCompat.Builder(appCtx,
                    DoomApp.CH_ALERTS)
                    .setSmallIcon(R.drawable.ic_doom).setContentTitle(title).setContentText(text)
                    .setStyle(new androidx.core.app.NotificationCompat.BigTextStyle().bigText(text))
                    .setAutoCancel(true);
            nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Exception ignored) {
        }
    }
}
