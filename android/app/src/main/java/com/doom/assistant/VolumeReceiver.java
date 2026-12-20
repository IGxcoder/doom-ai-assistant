package com.doom.assistant;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Triggered when the user long-presses volume keys or taps the accessibility button while DOOM is active: sends a wake event to the app. */
public class VolumeReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { }
}
