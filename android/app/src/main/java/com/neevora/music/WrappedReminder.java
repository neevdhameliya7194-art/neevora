package com.neevora.music;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.Calendar;

/**
 * Neevora Wrapped: once in early December ("your year so far") and once on
 * 1 January ("your whole year"), a notification that opens the year's story.
 * Checked by UpdateCheckWorker, which already runs every few hours.
 * The story itself is made in the app from listening on this phone.
 */
public class WrappedReminder {

    private static final String CHANNEL = "neevora_wrapped";
    private static final String PREFS = "neevora_wrapped";
    private static final String READY = "ready";

    // Set by the app (UpdaterPlugin.setWrappedReady): true when this phone has
    // enough listening for a Wrapped. No Wrapped, no notification.
    static void setReady(Context ctx, boolean ready) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(READY, ready).apply();
    }

    static void maybeNotify(Context ctx) {
        Calendar now = Calendar.getInstance();
        int month = now.get(Calendar.MONTH);
        int day = now.get(Calendar.DAY_OF_MONTH);
        int year = now.get(Calendar.YEAR);
        String key;
        String title;
        String text;
        if (month == Calendar.JANUARY && day <= 7) {
            key = "year-" + (year - 1);
            title = "Your " + (year - 1) + " in music is ready 🎉";
            text = "Your top songs, artists, minutes and listening personality for the whole year.";
        } else if (month == Calendar.DECEMBER && day <= 7) {
            key = "dec-" + year;
            title = "Neevora Wrapped " + year + " is here";
            text = "See your year in music so far, and share it with friends.";
        } else {
            return;
        }
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (prefs.getBoolean(key, false) || !prefs.getBoolean(READY, false)) return;
        // Only after 9 in the morning, so it isn't a midnight buzz.
        if (now.get(Calendar.HOUR_OF_DAY) < 9) return;
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Your year in music", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("When your Neevora Wrapped is ready");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open == null) open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("neevora_open", "#/recap?p=wrapped&play=1");
        open.putExtra("neevora_open_key", MainActivity.openKey(ctx));
        PendingIntent tap = PendingIntent.getActivity(ctx, 4310, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setColor(0xFF9E38FA);
        NotificationManagerCompat.from(ctx).notify(4310, n.build());
        prefs.edit().putBoolean(key, true).apply();
    }
}
