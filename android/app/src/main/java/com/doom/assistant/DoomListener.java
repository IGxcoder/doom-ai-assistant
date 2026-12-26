package com.doom.assistant;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Background "always listening" engine.
 *
 * Runs inside DoomService (foreground service) when the user turns on Always
 * Listening.
 * Uses Android's SpeechRecognizer in continuous-restart mode, watches for the
 * wake word
 * ("doom", "jarvis", "डूम", "जार्विस") and then sends the command to the DOOM
 * backend.
 * The backend decides whether to open an app / call / etc (via the doom_phone
 * tool), and
 * this class executes those actions through DoomAccessibilityService.
 */
public class DoomListener {
    private static final String TAG = "DoomListener";
    private static final String[] WAKE_WORDS = {
            "doom", "doom", "jarvis", "जार्विस", "डूम", "dum", "jarvis"
    };
    private static final long RESTART_DELAY_MS = 700;
    private static final long AFTER_SPEAK_RESUME_MS = 1200;

    private static volatile boolean running = false;
    private static volatile boolean busy = false; // processing a command or speaking
    private static SpeechRecognizer recognizer;
    private static Handler main; // main looper handler
    private static Context appCtx;
    private static boolean awaitingWake = true; // after wake word is heard, accept command directly too
    private static final long AWAIT_COMMAND_TIMEOUT_MS = 12000; // wait longer for full command (e.g. "call High Court Jio number")
    private static Runnable awaitTimeout;
    /** true while a one-shot listen (volume key) is active — accepts speech without the wake word. */
    private static volatile boolean oneShot = false;
    /** true once the user started speaking — we don't cut them off on silence mid-sentence. */
    private static volatile boolean userSpoke = false;

    public static boolean isRunning() {
        return running;
    }

    /** Called when the volume-key wake fires while Always Listening is already running. */
    public static void wakeNow(Context c) {
        if (!running) { listenOnce(c); return; }
        appCtx = c.getApplicationContext();
        if (main == null) main = new Handler(Looper.getMainLooper());
        oneShot = true; awaitingWake = false; busy = false; userSpoke = false;
        main.post(() -> { if (recognizer != null) { try { recognizer.cancel(); } catch (Exception ignored) {} } safeStartListening(); });
    }

    /** One-shot listen (volume keys) — works even when Always Listening is OFF. */
    public static synchronized void listenOnce(Context c) {
        appCtx = c.getApplicationContext();
        if (main == null) main = new Handler(Looper.getMainLooper());
        if (!hasPermission(appCtx)) { Log.w(TAG, "RECORD_AUDIO permission missing"); return; }
        if (!SpeechRecognizer.isRecognitionAvailable(appCtx)) { Log.w(TAG, "Speech recognition not available"); return; }
        oneShot = true; awaitingWake = false; busy = false; userSpoke = false; running = true;
        main.post(DoomListener::createAndListen);
        Log.i(TAG, "one-shot listen started (volume key)");
    }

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
        main.post(DoomListener::createAndListen);
        Log.i(TAG, "background listener started");
    }

    public static synchronized void stop() {
        running = false;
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

    /** Pause while DOOM is speaking so the mic does not hear itself. */
    public static void pauseForSpeaking() {
        busy = true;
        if (main != null)
            main.post(() -> {
                try {
                    if (recognizer != null)
                        recognizer.stopListening();
                } catch (Exception ignored) {
                }
            });
        if (main != null)
            main.postDelayed(() -> {
                busy = false;
                if (running)
                    safeStartListening();
            }, AFTER_SPEAK_RESUME_MS);
    }

    private static boolean hasPermission(Context c) {
        return Build.VERSION.SDK_INT < 23
                || c.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private static void createAndListen() {
        if (!running)
            return;
        try {
            if (recognizer != null) {
                recognizer.destroy();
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
                    // 7 = NO_MATCH, 6 = SPEECH_TIMEOUT, 5 = CLIENT, 8 = RECOGNIZER_BUSY, 9 = PERMISSION
                    // In one-shot mode or while awaiting a command, a silence timeout should NOT end
                    // the session — keep listening until the user actually speaks (or cancel).
                    if (oneShot && !userSpoke && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                        scheduleRestart(RESTART_DELAY_MS);
                        return;
                    }
                    if (!awaitingWake && !userSpoke && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                        scheduleRestart(RESTART_DELAY_MS);
                        return;
                    }
                    // For a one-shot listen that did produce speech but no result, end the session.
                    if (oneShot && userSpoke) { endOneShot(); return; }
                    scheduleRestart(RESTART_DELAY_MS);
                }

                @Override
                public void onResults(Bundle results) {
                    ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                    handleHeard(text);
                    scheduleRestart(RESTART_DELAY_MS);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                    // wake word can arrive in partial results — trigger immediately
                    if (text != null && !text.isEmpty() && wakeIndex(text) >= 0 && awaitingWake && !busy) {
                        Log.i(TAG, "wake word in partial: " + text);
                    }
                    // Mark that the user has started speaking (so silence no longer cuts them off)
                    if (text != null && !text.trim().isEmpty()) userSpoke = true;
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
        try {
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-IN");
            i.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            // Give the user plenty of time to finish a full command (e.g. "call High Court Jio number")
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3500L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 3000L);
            recognizer.startListening(i);
        } catch (Exception e) {
            Log.w(TAG, "startListening failed: " + e.getMessage());
            scheduleRestart(1500);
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

    /** Called with every final recognition result. */
    private static void handleHeard(String rawText) {
        if (rawText == null)
            return;
        final String text = rawText.trim();
        if (text.isEmpty())
            return;

        // One-shot (volume key): accept the full spoken text as the command — no wake word needed.
        if (oneShot) {
            String cmd = text;
            int wi0 = wakeIndex(text);
            if (wi0 >= 0) {
                String lower0 = text.toLowerCase(Locale.ROOT);
                int start0 = wi0;
                for (String w : WAKE_WORDS) if (lower0.startsWith(w, start0)) { start0 += w.length(); break; }
                cmd = text.substring(Math.min(start0, text.length())).replaceAll("^[,\\s]+", "").trim();
            }
            if (cmd.isEmpty()) { userSpoke = false; return; }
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
            // skip the wake word itself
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
                // wake word only — acknowledge and wait for the next phrase (with a timeout)
                Log.i(TAG, "wake word only, listening for command");
                if (awaitTimeout != null) main.removeCallbacks(awaitTimeout);
                awaitTimeout = () -> { awaitingWake = true; Log.i(TAG, "command timeout — back to wake mode"); };
                main.postDelayed(awaitTimeout, AWAIT_COMMAND_TIMEOUT_MS);
                return;
            }
        } else if (!awaitingWake) {
            // We already heard the wake word (previous utterance) — treat this as the
            // command
            command = text;
        } else {
            return; // no wake word, ignore chatter
        }

        if (awaitTimeout != null) main.removeCallbacks(awaitTimeout);
        awaitingWake = true;
        if (command == null || command.isEmpty())
            return;
        Log.i(TAG, "command heard: " + command);
        busy = true;
        sendToBackend(command);
    }

    /** Finish a one-shot listen session: if Always Listening pref is off, stop the listener entirely. */
    private static void endOneShot() {
        oneShot = false; userSpoke = false;
        if (appCtx != null && !DoomApi.prefs(appCtx).getBoolean("always_listen", false)) {
            // keep the listener running only until the command is processed; stop after idle restart
            if (main != null) main.postDelayed(() -> { if (!oneShot && !busy && appCtx != null && !DoomApi.prefs(appCtx).getBoolean("always_listen", false)) stop(); }, 9000);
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
                JSONObject action = j.optJSONObject("action"); // backend enqueues args under actions[] too
                if (reply != null && !reply.isEmpty()) {
                    pauseForSpeaking();
                    DoomVoice.speak(appCtx, reply, null);
                }
                // Execute the phone action directly (faster than waiting for the polling loop).
                // If the queue already delivered it, the accessibility service handles
                // duplicates harmlessly.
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
