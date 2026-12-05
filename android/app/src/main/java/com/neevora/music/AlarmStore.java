package com.neevora.music;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The wake-up alarm: when it rings, which days, and which songs.
 * Scheduled with Android's alarm clock (setAlarmClock): exact, works in
 * Doze, and shows in the status bar and on the lock screen like any alarm.
 */
final class AlarmStore {

    private static final String PREFS = "neevora_alarm";

    static final class Alarm {
        boolean on;
        int hour = 7;
        int minute = 0;
        // Days it repeats on, Calendar.SUNDAY..SATURDAY (1..7); none = once.
        boolean[] days = new boolean[8];
        boolean gentle = true;
        String label = "";
        JSONArray songs = new JSONArray();
        long snoozeUntil = 0;
    }

    private AlarmStore() {}

    static Alarm load(Context c) {
        Alarm a = new Alarm();
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject o = new JSONObject(p.getString("alarm", "{}"));
            a.on = o.optBoolean("on", false);
            a.hour = o.optInt("hour", 7);
            a.minute = o.optInt("minute", 0);
            JSONArray d = o.optJSONArray("days");
            if (d != null) for (int i = 0; i < d.length(); i++) {
                int day = d.optInt(i);
                if (day >= 1 && day <= 7) a.days[day] = true;
            }
            a.gentle = o.optBoolean("gentle", true);
            a.label = o.optString("label", "");
            JSONArray s = o.optJSONArray("songs");
            if (s != null) a.songs = s;
            a.snoozeUntil = o.optLong("snoozeUntil", 0);
        } catch (Exception ignored) {
            // nothing saved yet
        }
        return a;
    }

    static void save(Context c, Alarm a) {
        try {
            JSONObject o = new JSONObject();
            o.put("on", a.on);
            o.put("hour", a.hour);
            o.put("minute", a.minute);
            JSONArray d = new JSONArray();
            for (int i = 1; i <= 7; i++) if (a.days[i]) d.put(i);
            o.put("days", d);
            o.put("gentle", a.gentle);
            o.put("label", a.label);
            o.put("songs", a.songs);
            o.put("snoozeUntil", a.snoozeUntil);
            c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("alarm", o.toString()).apply();
        } catch (Exception ignored) {
            // nothing to save
        }
    }

    static boolean repeats(Alarm a) {
        for (int i = 1; i <= 7; i++) if (a.days[i]) return true;
        return false;
    }

    /** The next time it rings (ms), or 0 if it's off. */
    static long nextRing(Alarm a, long now) {
        if (a.snoozeUntil > now) return a.snoozeUntil; // snoozed (also a test alarm)
        if (!a.on) return 0;
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(now);
        cal.set(Calendar.HOUR_OF_DAY, a.hour);
        cal.set(Calendar.MINUTE, a.minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i < 8; i++) {
            if (cal.getTimeInMillis() > now + 1000 && (!repeats(a) || a.days[cal.get(Calendar.DAY_OF_WEEK)])) return cal.getTimeInMillis();
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }
        return 0;
    }

    private static PendingIntent ringIntent(Context c) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.RING);
        return PendingIntent.getBroadcast(c, 77, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static boolean canSchedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
    }

    /** Set (or clear) Android's alarm for the next ring. */
    static long schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent ring = ringIntent(c);
        am.cancel(ring);
        long at = nextRing(load(c), System.currentTimeMillis());
        if (at == 0 || !canSchedule(c)) return 0;
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent show = PendingIntent.getActivity(c, 78, open != null ? open : new Intent(), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), ring);
        return at;
    }

    /** It just rang: one-time alarms switch off; repeating ones move to the next day. */
    static void afterRing(Context c) {
        Alarm a = load(c);
        a.snoozeUntil = 0;
        if (!repeats(a)) a.on = false;
        save(c, a);
        schedule(c);
    }

    static void snooze(Context c, int minutes) {
        Alarm a = load(c);
        a.snoozeUntil = System.currentTimeMillis() + minutes * 60_000L;
        save(c, a);
        schedule(c);
    }
}
