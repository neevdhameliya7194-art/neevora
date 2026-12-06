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
import java.text.NumberFormat;
import java.util.Calendar;
import java.util.Locale;

/**
 * Neevora Wrapped: a notification once a week that opens the year's story,
 * while this phone has enough listening for one ("your year so far"; in
 * December "Wrapped is here", in early January "your whole year").
 * Checked by UpdateCheckWorker, which already runs every few hours.
 * The story itself is made in the app from listening on this phone; the app
 * tells us (UpdaterPlugin.setWrappedReady) whether it's ready, its minutes
 * and top artist, and whether reminders are on.
 */
public class WrappedReminder {

    private static final String CHANNEL = "neevora_wrapped";
    static final String PREFS = "neevora_wrapped";
    private static final String READY = "ready";
    private static final String LAST = "last_at";
    static final long WEEK = 7L * 24 * 60 * 60 * 1000;

    // Set by the app: whether a Wrapped is ready, and what's in it.
    static void setInfo(Context ctx, boolean ready, int minutes, String artist, String year, boolean remind, String newsSeen) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(READY, ready)
            .putInt("minutes", Math.max(0, minutes))
            .putString("artist", artist == null ? "" : artist)
            .putString("year", year == null ? "" : year)
            .putBoolean("remind", remind)
            .putString("news_seen", newsSeen == null ? "" : newsSeen)
            .apply();
    }

    static boolean remindersOn(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("remind", true);
    }

    // Daytime only (9 in the morning to 10 at night), so it's never a late-night buzz.
    static boolean awake() {
        int h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        return h >= 9 && h < 22;
    }

    static boolean mayNotify(Context ctx) {
        return Build.VERSION.SDK_INT < 33
            || ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    // A tap opens this page of Neevora (with this phone's own key, see MainActivity.openKey).
    static PendingIntent open(Context ctx, String page, int code) {
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open == null) open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("neevora_open", page);
        open.putExtra("neevora_open_key", MainActivity.openKey(ctx));
        return PendingIntent.getActivity(ctx, code, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** True when a notification was posted (so the check doesn't post another one too). */
    static boolean maybeNotify(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(READY, false) || !remindersOn(ctx) || !awake() || !mayNotify(ctx)) return false;
        long now = System.currentTimeMillis();
        if (now - prefs.getLong(LAST, 0) < WEEK) return false;

        Calendar cal = Calendar.getInstance();
        int month = cal.get(Calendar.MONTH);
        int day = cal.get(Calendar.DAY_OF_MONTH);
        String year = prefs.getString("year", "");
        if (year.isEmpty()) year = String.valueOf(cal.get(Calendar.YEAR));
        int minutes = prefs.getInt("minutes", 0);
        String artist = prefs.getString("artist", "");
        String mins = NumberFormat.getIntegerInstance(new Locale("en", "IN")).format(minutes);

        String title;
        if (month == Calendar.JANUARY && day <= 7) title = "Your " + year + " in music is ready 🎉";
        else if (month == Calendar.DECEMBER || month == Calendar.JANUARY) title = "Your Neevora Wrapped " + year + " is waiting 🎁";
        else title = "Your " + year + " in music so far";
        String text = mins + " minutes of music" + (artist.isEmpty() ? "" : ", with " + artist + " on top")
            + ". Tap to play your story and share it.";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Your year in music", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Your Neevora Wrapped, once a week");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open(ctx, "#/recap?p=wrapped&play=1", 4310))
            .setAutoCancel(true)
            .setColor(0xFF9E38FA);
        NotificationManagerCompat.from(ctx).notify(4310, n.build());
        prefs.edit().putLong(LAST, now).apply();
        return true;
    }
}
