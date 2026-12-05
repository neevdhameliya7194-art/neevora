package com.neevora.music;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;

/**
 * Music Time Capsules: when a capsule the listener sealed is ready to open,
 * this posts a notification, even if Neevora is closed (WorkManager survives
 * restarts). Tapping it opens the app on the capsules page.
 */
public class CapsuleReminderWorker extends Worker {

    static final String CHANNEL = "capsules";

    public CapsuleReminderWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    /** One reminder per capsule; scheduling the same id again replaces it. */
    static void schedule(Context ctx, String id, long at, String title, String text) {
        schedule(ctx, id, at, title, text, null, null);
    }

    /**
     * kind "releases": a new song or album from an artist the listener follows or
     * plays a lot (its own notification channel); url: the app page to open.
     */
    static void schedule(Context ctx, String id, long at, String title, String text, String kind, String url) {
        long delay = Math.max(0, at - System.currentTimeMillis());
        Data data = new Data.Builder().putString("id", id).putString("title", title).putString("text", text)
            .putString("kind", kind).putString("url", url).build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(CapsuleReminderWorker.class)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .setInputData(data)
            .build();
        WorkManager.getInstance(ctx).enqueueUniqueWork("capsule-" + id, ExistingWorkPolicy.REPLACE, req);
    }

    static void cancel(Context ctx, String id) {
        WorkManager.getInstance(ctx).cancelUniqueWork("capsule-" + id);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return Result.success(); // the listener didn't allow notifications
        }
        String id = getInputData().getString("id");
        String title = getInputData().getString("title");
        String text = getInputData().getString("text");
        if (id == null) id = "";
        boolean release = "releases".equals(getInputData().getString("kind"));
        String url = getInputData().getString("url");
        if (url == null || !url.matches("^#/[A-Za-z0-9/_?=&.%-]{0,200}$")) url = release ? "#/" : "#/capsules";
        String channel = release ? "releases" : CHANNEL;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = release
                ? new NotificationChannel(channel, "New releases", NotificationManager.IMPORTANCE_DEFAULT)
                : new NotificationChannel(CHANNEL, "Music Time Capsules", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription(release ? "New songs and albums from artists you listen to" : "When a time capsule you sealed is ready to open");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open == null) open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("neevora_open", url);
        open.putExtra("neevora_open_key", MainActivity.openKey(ctx));
        int code = ("capsule-" + id).hashCode();
        PendingIntent tap = PendingIntent.getActivity(ctx, code, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String body = text == null ? "" : text;
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle(title == null || title.isEmpty() ? (release ? "New music for you" : "Your time capsule is ready") : title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(release ? NotificationCompat.CATEGORY_RECOMMENDATION : NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setColor(0xFF9E38FA);
        try {
            NotificationManagerCompat.from(ctx).notify(code, n.build());
        } catch (SecurityException ignored) {
            // notifications switched off in the meantime
        }
        return Result.success();
    }
}
