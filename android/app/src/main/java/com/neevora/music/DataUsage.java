package com.neevora.music;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import java.util.Calendar;
import java.util.Locale;

/**
 * How much data Neevora's own player really downloaded, per calendar month,
 * split into Wi-Fi and mobile data (everything that isn't Wi-Fi). Counted by
 * the player's HTTP source (PlaybackService), so it works whether or not the
 * page is open, and saved every few seconds rather than on every chunk.
 */
final class DataUsage {

    private static final String PREFS = "neevora_usage";

    private static Context app;
    private static long pendingWifi = 0;
    private static long pendingMobile = 0;
    private static long lastSave = 0;
    private static long lastNetCheck = 0;
    private static boolean onWifi = false;
    // Is song data still coming in, and how fast (for a slow connection vs a dead one)?
    private static long lastBytesAt = 0;
    private static long windowStart = 0;
    private static long windowBytes = 0;
    private static long kbps = 0;

    private DataUsage() {}

    static synchronized void init(Context ctx) {
        if (app == null) app = ctx.getApplicationContext();
    }

    /** Bytes that just came in over the network (called on the loading thread). */
    static synchronized void add(int bytes) {
        if (app == null || bytes <= 0) return;
        long now = SystemClock.elapsedRealtime();
        lastBytesAt = now;
        if (windowStart == 0) windowStart = now;
        windowBytes += bytes;
        if (now - windowStart >= 3000) {
            kbps = windowBytes * 8 / (now - windowStart);
            windowStart = now;
            windowBytes = 0;
        }
        // Asking Android which network is in use for every chunk would be wasteful.
        if (now - lastNetCheck > 2000) {
            onWifi = isWifi(app);
            lastNetCheck = now;
        }
        if (onWifi) pendingWifi += bytes;
        else pendingMobile += bytes;
        if (now - lastSave > 5000) save();
    }

    /** Milliseconds since song data last arrived (-1: none yet). */
    static synchronized long msSinceBytes() {
        return lastBytesAt == 0 ? -1 : SystemClock.elapsedRealtime() - lastBytesAt;
    }

    /** Recent download speed in kilobits per second (0 when nothing is coming in). */
    static synchronized long recentKbps() {
        return lastBytesAt == 0 || SystemClock.elapsedRealtime() - lastBytesAt > 4000 ? 0 : kbps;
    }

    static synchronized void flush() {
        save();
    }

    private static void save() {
        lastSave = SystemClock.elapsedRealtime();
        if (app == null || (pendingWifi == 0 && pendingMobile == 0)) return;
        SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String m = month(0);
        prefs.edit()
            .putLong(m + ".wifi", prefs.getLong(m + ".wifi", 0) + pendingWifi)
            .putLong(m + ".mobile", prefs.getLong(m + ".mobile", 0) + pendingMobile)
            .apply();
        pendingWifi = 0;
        pendingMobile = 0;
    }

    /** { month, wifi, mobile, previous: { month, wifi, mobile } } */
    static synchronized JSObject usage(Context ctx) {
        init(ctx);
        save();
        SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject o = monthUsage(prefs, month(0));
        o.put("previous", monthUsage(prefs, month(1)));
        return o;
    }

    /** Starts this month's count again. */
    static synchronized void reset(Context ctx) {
        init(ctx);
        pendingWifi = 0;
        pendingMobile = 0;
        String m = month(0);
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(m + ".wifi").remove(m + ".mobile").apply();
    }

    private static JSObject monthUsage(SharedPreferences prefs, String m) {
        JSObject o = new JSObject();
        o.put("month", m);
        o.put("wifi", prefs.getLong(m + ".wifi", 0));
        o.put("mobile", prefs.getLong(m + ".mobile", 0));
        return o;
    }

    // "2026-11" for this month, "2026-10" for monthsBack = 1.
    private static String month(int monthsBack) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.DAY_OF_MONTH, 1);
        c.add(Calendar.MONTH, -monthsBack);
        return String.format(Locale.US, "%04d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1);
    }

    static boolean isWifi(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            NetworkCapabilities caps = n == null ? null : cm.getNetworkCapabilities(n);
            return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
        } catch (Throwable t) {
            return false;
        }
    }
}
