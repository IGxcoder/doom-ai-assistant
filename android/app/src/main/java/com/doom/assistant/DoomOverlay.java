package com.doom.assistant;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

/**
 * Floating DOOM button — appears over every app, and also over the lock screen.
 * Tap it to trigger a one-shot voice command (DOOM speaks "Haan, Master?" and
 * opens the mic,
 * then closes it again). Drag it anywhere; it remembers its position.
 */
public class DoomOverlay {
    private static final String TAG = "DoomOverlay";
    private static View view;
    private static WindowManager wm;
    private static WindowManager.LayoutParams lp;
    private static boolean visible = false;

    public static boolean isVisible() {
        return visible;
    }

    public static synchronized void show(Context c) {
        if (visible || c == null)
            return;
        try {
            Context ctx = c.getApplicationContext();
            wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
            if (wm == null)
                return;
            if (!android.provider.Settings.canDrawOverlays(ctx))
                return; // needs "Display over other apps"

            TextView tv = new TextView(ctx);
            tv.setText("DOOM");
            tv.setTextColor(Color.parseColor("#3DFF8F"));
            tv.setTextSize(11);
            tv.setGravity(Gravity.CENTER);
            tv.setPadding(18, 10, 18, 10);
            tv.setTypeface(android.graphics.Typeface.create("sans-serif-condensed", android.graphics.Typeface.BOLD));
            GradientDrawable g = new GradientDrawable();
            g.setCornerRadius(40);
            g.setColor(Color.parseColor("#CC041008"));
            g.setStroke(3, Color.parseColor("#3DFF8F"));
            tv.setBackground(g);

            lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.START | Gravity.TOP;
            lp.x = 20;
            lp.y = 300;

            // drag + tap detection
            tv.setOnTouchListener(new View.OnTouchListener() {
                float downX, downY;
                int startX, startY;
                long downTime;

                @Override
                public boolean onTouch(View v, MotionEvent e) {
                    switch (e.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            downX = e.getRawX();
                            downY = e.getRawY();
                            startX = lp.x;
                            startY = lp.y;
                            downTime = System.currentTimeMillis();
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            lp.x = startX + (int) (e.getRawX() - downX);
                            lp.y = startY + (int) (e.getRawY() - downY);
                            try {
                                wm.updateViewLayout(v, lp);
                            } catch (Exception ignored) {
                            }
                            return true;
                        case MotionEvent.ACTION_UP:
                            long dt = System.currentTimeMillis() - downTime;
                            if (dt < 500) { // tap (not a drag)
                                try {
                                    DoomListener.listenOnce(ctx);
                                } catch (Exception ignored) {
                                }
                            }
                            return true;
                    }
                    return false;
                }
            });

            wm.addView(tv, lp);
            view = tv;
            visible = true;
        } catch (Exception ignored) {
        }
    }

    public static synchronized void hide(Context c) {
        if (!visible || wm == null || view == null) {
            visible = false;
            return;
        }
        try {
            wm.removeView(view);
        } catch (Exception ignored) {
        }
        view = null;
        visible = false;
    }
}
