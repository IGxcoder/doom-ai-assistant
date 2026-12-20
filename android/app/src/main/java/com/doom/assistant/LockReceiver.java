package com.doom.assistant;

import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.provider.Settings;

/** Phone lock/unlock helpers (lock needs Device Admin; unlock wakes the screen and opens DOOM on lock screen). */
public class LockReceiver extends android.content.BroadcastReceiver {
    public static class AdminReceiver extends android.app.admin.DeviceAdminReceiver { }
    @Override public void onReceive(Context c, Intent i) { }

    public static void lockNow(Context c) {
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE);
            if (dpm != null && dpm.isAdminActive(new ComponentName(c, AdminReceiver.class))) dpm.lockNow();
            else { Intent i = new Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN); i.putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, new ComponentName(c, AdminReceiver.class)); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); }
        } catch (Exception ignored) {}
    }
    public static void unlock(Context c) {
        try {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "DOOM::unlock"); wl.acquire(5000);
            if (!pm.isInteractive()) { Intent i = new Intent(c, MainActivity.class); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP); c.startActivity(i); }
        } catch (Exception ignored) {}
    }
    public static void stayAwake(Context c, boolean on) { try { Settings.Global.putInt(c.getContentResolver(), Settings.Global.STAY_ON_WHILE_PLUGGED_IN, on ? 7 : 0); } catch (Exception ignored) {} }
}
