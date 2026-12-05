package com.neevora.music;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * Rings the wake-up alarm (Android's alarm clock calls this), and sets it
 * again after the phone restarts or the time changes.
 */
public class AlarmReceiver extends BroadcastReceiver {

    static final String RING = "com.neevora.music.ALARM_RING";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (RING.equals(action)) {
            Intent play = new Intent(context, PlaybackService.class).setAction(PlaybackService.ACTION_ALARM);
            try {
                // Alarm-clock alarms may start a foreground service from the background.
                ContextCompat.startForegroundService(context, play);
            } catch (Exception e) {
                AlarmStore.afterRing(context);
            }
            return;
        }
        // Phone restarted, time or time zone changed, app updated: set it again.
        AlarmStore.schedule(context);
    }
}
