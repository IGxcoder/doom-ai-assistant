package com.doom.assistant;

import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.telecom.Call;
import android.telecom.CallAudioState;
import android.telecom.InCallService;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * DOOM as your call secretary: when a call arrives this service pops up the full-screen JARVIS
 * call screen (MainActivity ACTION_INCOMING_CALL) with Answer / Reject / Let DOOM handle it.
 * "AI Answer" asks the backend for a DOOM greeting, speaks it, and answers the call.
 */
public class DoomCallService extends InCallService {
    public static DoomCallService INSTANCE;
    private OnCallListener listener; private Call current; private String callerNumber = "";
    public interface OnCallListener { void onState(String state, String number); }
    public static void setListener(OnCallListener l) { if (INSTANCE != null) INSTANCE.listener = l; }

    @Override public void onCreate() { super.onCreate(); INSTANCE = this; }

    @Override public void onCallAdded(Call call) {
        super.onCallAdded(call); current = call; callerNumber = call.getDetails().getHandle() != null ? call.getDetails().getHandle().getSchemeSpecificPart() : "Unknown";
        call.registerCallback(new Call.Callback() {
            @Override public void onStateChanged(Call c, int state) {
                String s = stateName(state); if (listener != null) listener.onState(s, callerNumber);
                if (state == Call.STATE_DISCONNECTED && c == current) current = null;
            }
        });
        if (call.getDetails().getState() == Call.STATE_RINGING) startIncomingUiAndAutoAnswer(call);
    }

    @Override public void onCallRemoved(Call call) { super.onCallRemoved(call); if (call == current) current = null; }

    private String stateName(int state) {
        switch (state) {
            case Call.STATE_RINGING: return "ringing";
            case Call.STATE_DIALING: return "dialing";
            case Call.STATE_ACTIVE: return "active";
            case Call.STATE_HOLDING: return "holding";
            case Call.STATE_DISCONNECTED: return "disconnected";
            default: return "other";
        }
    }

    private void startIncomingUiAndAutoAnswer(Call call) {
        Intent i = new Intent(this, MainActivity.class); i.setAction(MainActivity.ACTION_INCOMING_CALL);
        i.putExtra("number", callerNumber); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(i);
        if (DoomApi.prefs(this).getBoolean("auto_answer", false)) {
            new Handler(Looper.getMainLooper()).postDelayed(() -> { if (current != null && current.getDetails().getState() == Call.STATE_RINGING) { answer(); speakGreeting(); } }, 1500);
        }
    }

    public void answer() { try { if (current != null) current.answer(android.telecom.VideoProfile.STATE_AUDIO_ONLY); } catch (Exception ignored) {} }
    public void end() { try { if (current != null) current.disconnect(); } catch (Exception ignored) {} }
    public void hold(boolean h) { try { if (current != null) { if (h) current.hold(); else current.unhold(); } } catch (Exception ignored) {} }
    public void mute(boolean m) { try { setMuted(m); } catch (Exception ignored) {} }
    public void speaker(boolean on) { try { setAudioRoute(on ? CallAudioState.ROUTE_SPEAKER : CallAudioState.ROUTE_EARPIECE); } catch (Exception ignored) {} }
    public void sendDtmf(char c) { try { if (current != null) current.playDtmfTone(c); } catch (Exception ignored) {} }

    /** Ghost-speak into the call: play audio through speaker so the caller hears DOOM. */
    public static void speakToCall(String text) { DoomVoice.speak(null, text, null); }

    /** On incoming call: ask DOOM what to say, then speak it on speaker. */
    private void speakGreeting() {
        new Thread(() -> {
            try {
                DoomApi.Cb cb = new DoomApi.Cb() {
                    @Override public void ok(JSONObject body, String raw) { String reply = body != null ? body.optString("reply", "Hello, this is DOOM, assistant of Master Vansham. He is currently unavailable. How may I help you?") : "Hello, this is DOOM. Master is unavailable."; speaker(true); DoomVoice.speak(DoomCallService.this, reply, null); }
                    @Override public void err(String msg) { speaker(true); DoomVoice.speak(DoomCallService.this, "Hello, this is DOOM, assistant of Master Vansham. He is not able to take the call right now. Please leave your message.", null); }
                };
                JSONObject body = new JSONObject(); body.put("message", "Incoming call from " + callerNumber + ". Master has auto-answered the call with AI. Say a short 1-2 sentence polite greeting as DOOM's call secretary in English, asking how you can help. Plain text only."); body.put("conversationId", "call");
                DoomApi.post(getApplicationContext(), "/api/chat", body, new DoomApi.Cb() {
                    @Override public void ok(JSONObject b, String raw) { String reply = b != null ? b.optString("reply", "Hello, this is DOOM, Master's personal assistant. How may I assist you?") : "Hello, this is DOOM."; speaker(true); DoomVoice.speak(DoomCallService.this, reply, null); }
                    @Override public void err(String msg) { speaker(true); DoomVoice.speak(DoomCallService.this, "Hello, this is DOOM, Master's personal assistant. Master is unavailable right now. How may I help you?", null); }
                });
            } catch (Exception e) { speaker(true); DoomVoice.speak(DoomCallService.this, "Hello, this is DOOM, Master's personal assistant. How may I help you?", null); }
        }).start();
    }
}
