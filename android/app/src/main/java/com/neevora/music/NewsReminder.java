package com.neevora.music;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "New in Neevora": features announced in the cloud's /app/news.json (newest
 * first), as a notification now and then, even when Neevora is closed.
 * At most one every 3 days, only news from the last 45 days, never one this
 * listener already saw in the app, and only features this version has (newer
 * ones come with the update notification). Checked by UpdateCheckWorker.
 */
public class NewsReminder {

    private static final String CHANNEL = "neevora_news";
    private static final String PREFS = "neevora_news";
    private static final long DAY = 24L * 60 * 60 * 1000;

    static int codeOf(String v) {
        String[] p = (v == null ? "" : v).split("\\.");
        int[] n = new int[3];
        for (int i = 0; i < 3 && i < p.length; i++) {
            try {
                n[i] = Integer.parseInt(p[i].trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return n[0] * 10000 + n[1] * 100 + n[2];
    }

    static void maybeNotify(Context ctx) throws Exception {
        if (BuildConfig.NEEVORA_CLOUD.isEmpty() || !WrappedReminder.remindersOn(ctx) || !WrappedReminder.awake() || !WrappedReminder.mayNotify(ctx)) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("last_at", 0) < 3 * DAY) return;

        URL url = new URL(BuildConfig.NEEVORA_CLOUD + "/app/news.json?t=" + now);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestProperty("Accept", "application/json");
        if (c.getResponseCode() != 200) return;
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
            String line;
            while ((line = r.readLine()) != null && sb.length() < 200000) sb.append(line);
        }
        JSONArray list = new JSONArray(sb.toString());

        // Seen in the app (sent by the app) or already announced here.
        Set<String> done = new HashSet<>(Arrays.asList(ctx.getSharedPreferences(WrappedReminder.PREFS, Context.MODE_PRIVATE).getString("news_seen", "").split(",")));
        done.addAll(Arrays.asList(prefs.getString("sent", "").split(",")));
        SimpleDateFormat day = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        for (int i = 0; i < list.length() && i < 50; i++) {
            JSONObject n = list.optJSONObject(i);
            if (n == null) continue;
            String id = n.optString("id", "");
            String title = n.optString("title", "");
            String text = n.optString("text", "");
            String href = n.optString("href", "");
            if (id.isEmpty() || id.contains(",") || title.isEmpty() || done.contains(id)) continue;
            if (!href.matches("^#/[A-Za-z0-9/_?=&.%-]{0,200}$")) continue;
            if (codeOf(n.optString("minVersion", "0")) > BuildConfig.VERSION_CODE) continue;
            long at;
            try {
                at = day.parse(n.optString("date", "")).getTime();
            } catch (Exception e) {
                continue;
            }
            if (now - at > 45 * DAY) continue;
            post(ctx, title, text, href);
            String sent = (prefs.getString("sent", "") + "," + id).replaceAll("^,", "");
            // Keep the list short: the newest 40 ids.
            String[] ids = sent.split(",");
            if (ids.length > 40) sent = String.join(",", Arrays.copyOfRange(ids, ids.length - 40, ids.length));
            prefs.edit().putLong("last_at", now).putString("sent", sent).apply();
            return;
        }
    }

    private static void post(Context ctx, String title, String text, String href) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "New features", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Now and then, when Neevora gets something new to try");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        String body = text.isEmpty() ? "New in Neevora. Tap to try it." : text;
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(WrappedReminder.open(ctx, href, 4320))
            .setAutoCancel(true)
            .setColor(0xFF9E38FA);
        NotificationManagerCompat.from(ctx).notify(4320, b.build());
    }
}
