package com.doom.assistant;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/**
 * Keeps DOOM's foreground service alive 24x7.
 *
 * Android (especially after 12h in the background) can stop a foreground
 * service; some OEMs
 * (Xiaomi/Oppo/Vivo/Samsung) kill it aggressively. WorkManager runs a periodic
 * job even after
 * the process is killed or the phone reboots, so every ~15 minutes we check
 * whether the
 * service is running and restart it if the user is logged in and the service
 * was left ON.
 */
public class DoomKeepAlive extends Worker {
    private static final String WORK_NAME = "doom_keep_alive";

    public DoomKeepAlive(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @Override
    public @NonNull Result doWork() {
        Context c = getApplicationContext();
        try {
            boolean serviceWanted = DoomApi.loggedIn(c) && DoomApi.prefs(c).getBoolean("service_on", true);
            if (serviceWanted && !DoomService.running) {
                DoomService.start(c);
            }
            // If the user turned on Always Listening, make sure the listener is alive too.
            if (serviceWanted && DoomApi.prefs(c).getBoolean("always_listen", false) && DoomService.running
                    && !DoomListener.isRunning()) {
                DoomListener.start(c);
            }
        } catch (Exception ignored) {
        }
        return Result.success();
    }

    /** Schedule the periodic check (15 min is the minimum WorkManager interval). */
    public static void schedule(Context c) {
        try {
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(DoomKeepAlive.class, 15, TimeUnit.MINUTES)
                    .setInitialDelay(1, TimeUnit.MINUTES)
                    .build();
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
        } catch (Exception ignored) {
        }
    }

    public static void cancel(Context c) {
        try {
            WorkManager.getInstance(c).cancelUniqueWork(WORK_NAME);
        } catch (Exception ignored) {
        }
    }
}
