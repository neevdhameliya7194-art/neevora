package com.neevora.music;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Checks Neevora's cloud for a new version every few hours, even when the app
 * is closed, and posts a notification with what's new (once per version).
 * Tapping it opens Neevora, where the update downloads and installs.
 */
public class UpdateCheckWorker extends Worker {

    static final String CHANNEL = "neevora_updates";
    private static final String PREFS = "neevora_updates";

    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    /** Every 6 hours, only with internet. Safe to call on every app start. */
    public static void schedule(Context ctx) {
        if (BuildConfig.NEEVORA_CLOUD.isEmpty()) return;
        Constraints online = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(UpdateCheckWorker.class, 6, TimeUnit.HOURS)
            .setConstraints(online)
            .setInitialDelay(2, TimeUnit.MINUTES)
            .build();
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("neevora-update-check", ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** One check right away (used when testing). */
    public static void checkNow(Context ctx) {
        WorkManager.getInstance(ctx).enqueue(new OneTimeWorkRequest.Builder(UpdateCheckWorker.class).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        // Reminders, one at a time: the weekly Wrapped, else a new feature now and then.
        boolean reminded = false;
        try {
            reminded = WrappedReminder.maybeNotify(ctx);
        } catch (Exception ignored) {
        }
        if (!reminded) {
            try {
                NewsReminder.maybeNotify(ctx);
            } catch (Exception ignored) {
            }
        }
        try {
            URL url = new URL(BuildConfig.NEEVORA_CLOUD + "/app/version.json?t=" + System.currentTimeMillis());
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) return Result.retry();
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
            }
            JSONObject v = new JSONObject(sb.toString());
            int latest = v.optInt("code", 0);
            if (latest <= BuildConfig.VERSION_CODE) return Result.success();

            SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (prefs.getInt("notified", 0) >= latest) return Result.success(); // already told them about this one
            String label = v.optString("label", "v" + v.optString("version", ""));
            String notes = v.optString("notes", "New features and fixes.");
            notify(ctx, label, notes);
            prefs.edit().putInt("notified", latest).apply();
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("When a new version of Neevora is ready, with what's new");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    private static void notify(Context ctx, String label, String notes) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return; // the listener didn't allow notifications
        }
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle("Neevora " + label + " is available")
            .setContentText(notes)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(notes + "\n\nTap to update."))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setColor(0xFF9E38FA);
        NotificationManagerCompat.from(ctx).notify(4201, n.build());
    }
}
