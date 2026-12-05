package com.neevora.music;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

/** Wake up to music: the page sets the alarm here (AlarmStore). */
@CapacitorPlugin(name = "NeevoraAlarm")
public class AlarmPlugin extends Plugin {

    private JSObject state() {
        AlarmStore.Alarm a = AlarmStore.load(getContext());
        JSObject o = new JSObject();
        o.put("on", a.on);
        o.put("hour", a.hour);
        o.put("minute", a.minute);
        JSArray d = new JSArray();
        for (int i = 1; i <= 7; i++) if (a.days[i]) d.put(i);
        o.put("days", d);
        o.put("gentle", a.gentle);
        o.put("label", a.label);
        o.put("songCount", a.songs.length());
        o.put("next", AlarmStore.nextRing(a, System.currentTimeMillis()));
        o.put("allowed", AlarmStore.canSchedule(getContext()));
        return o;
    }

    @PluginMethod
    public void get(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void set(PluginCall call) {
        AlarmStore.Alarm a = AlarmStore.load(getContext());
        a.on = call.getBoolean("on", true);
        a.hour = Math.max(0, Math.min(23, call.getInt("hour", a.hour)));
        a.minute = Math.max(0, Math.min(59, call.getInt("minute", a.minute)));
        a.days = new boolean[8];
        JSArray days = call.getArray("days", new JSArray());
        for (int i = 0; i < days.length(); i++) {
            int day = days.optInt(i);
            if (day >= 1 && day <= 7) a.days[day] = true;
        }
        a.gentle = call.getBoolean("gentle", true);
        a.label = call.getString("label", "");
        JSONArray songs = call.getArray("songs", null);
        if (songs != null) a.songs = songs;
        a.snoozeUntil = 0;
        AlarmStore.save(getContext(), a);
        AlarmStore.schedule(getContext());
        call.resolve(state());
    }

    @PluginMethod
    public void off(PluginCall call) {
        AlarmStore.Alarm a = AlarmStore.load(getContext());
        a.on = false;
        a.snoozeUntil = 0;
        AlarmStore.save(getContext(), a);
        AlarmStore.schedule(getContext());
        call.resolve(state());
    }

    // Android 12–13: alarms need the listener's OK ("Alarms & reminders").
    @PluginMethod
    public void openPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception ignored) {
                // no such screen on this phone
            }
        }
        call.resolve();
    }

    // Try it now: rings straight away with the saved songs (the alarm itself stays as it is).
    @PluginMethod
    public void test(PluginCall call) {
        Intent play = new Intent(getContext(), PlaybackService.class).setAction(PlaybackService.ACTION_ALARM).putExtra("test", true);
        androidx.core.content.ContextCompat.startForegroundService(getContext(), play);
        call.resolve();
    }
}
