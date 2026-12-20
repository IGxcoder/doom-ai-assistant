package com.doom.assistant;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class DoomReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (DoomApi.loggedIn(c)) DoomService.start(c);
    }
}
