package com.neevora.music;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayList;
import java.util.List;

/**
 * The page's remote control for Neevora's background music player
 * (PlaybackService). See src/lib/nativeAudio.js for the calls and messages.
 * Every message carries the id the page gave the song, so it can ignore
 * anything a song it has moved on from still reports.
 */
@CapacitorPlugin(name = "NeevoraAudio")
public class AudioPlugin extends Plugin {

    private static volatile AudioPlugin current;

    /** Is the page there to decide what plays next? */
    static boolean listening() {
        return current != null;
    }

    private final Handler main = new Handler(Looper.getMainLooper());

    // Songs Android can play on its own: what Android Auto shows, and the
    // alarm's songs come from the same kind of list (NativeLibrary).
    @PluginMethod
    public void setLibrary(PluginCall call) {
        try {
            org.json.JSONArray sections = call.getArray("sections", new JSArray());
            NativeLibrary.save(getContext(), sections);
            // Podcasts the listener follows (for the car's Podcasts tab), when sent.
            if (call.getData().has("podcasts")) NativeLibrary.savePodcasts(getContext(), call.getArray("podcasts", new JSArray()));
            call.resolve();
        } catch (Exception e) {
            call.reject("Bad library");
        }
    }
    private ListenableFuture<MediaController> future;
    private MediaController controller;
    private final List<Runnable> waiting = new ArrayList<>();
    private boolean endedSent = false;
    // After the player moves on to the preloaded song by itself: its id, until
    // the controller has caught up (so no late message about the old song slips out).
    private String expectId = null;
    private ConnectivityManager.NetworkCallback netCallback;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (controller == null || !controller.isPlaying()) return;
            send();
            main.postDelayed(this, 500);
        }
    };

    @Override
    public void load() {
        current = this;
        DataUsage.init(getContext());
        watchNetwork();
    }

    // The player moved on to the preloaded song by itself (gapless or crossfade).
    static void advanced(String id) {
        AudioPlugin p = current;
        if (p == null) return;
        Runnable r = () -> {
            p.expectId = id;
            p.endedSent = false;
            JSObject o = new JSObject();
            o.put("id", id);
            p.notifyListeners("advanced", o);
        };
        // Right away when we can, before the controller hears about the new song.
        if (Looper.myLooper() == Looper.getMainLooper()) r.run();
        else p.main.post(r);
    }

    // From the notification, lock screen or headphones.
    static void remote(String action) {
        AudioPlugin p = current;
        if (p == null) return;
        JSObject o = new JSObject();
        o.put("action", action);
        p.notifyListeners("remote", o);
    }

    /* ---------- Connecting to the player (on the main thread) ---------- */

    private void withPlayer(Runnable task) {
        main.post(() -> {
            if (controller != null && controller.isConnected()) {
                task.run();
                return;
            }
            waiting.add(task);
            if (future != null) return;
            SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), PlaybackService.class));
            future = new MediaController.Builder(getContext(), token).buildAsync();
            future.addListener(() -> {
                try {
                    controller = future.get();
                    controller.addListener(listener);
                } catch (Exception e) {
                    controller = null;
                }
                future = null;
                List<Runnable> run = new ArrayList<>(waiting);
                waiting.clear();
                for (Runnable r : run) {
                    if (controller != null) r.run();
                }
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private final Player.Listener listener = new Player.Listener() {
        @Override
        public void onEvents(Player player, Player.Events events) {
            if (events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_MEDIA_ITEM_TRANSITION)) {
                if (stale()) return;
                if (player.getPlaybackState() == Player.STATE_ENDED) {
                    if (!endedSent) {
                        endedSent = true;
                        JSObject o = base();
                        o.put("ended", true);
                        notifyListeners("state", o);
                    }
                    return;
                }
                send();
                main.removeCallbacks(ticker);
                if (player.isPlaying()) main.postDelayed(ticker, 500);
            }
        }

        @Override
        public void onPlayerError(PlaybackException error) {
            JSObject o = base();
            o.put("message", error.getErrorCodeName());
            o.put("code", error.errorCode);
            // The service saw the real cause (this copy lost the HTTP status).
            boolean fresh = PlaybackService.lastErrorCode == error.errorCode && SystemClock.elapsedRealtime() - PlaybackService.lastErrorAt < 10000;
            o.put("network", fresh ? PlaybackService.lastErrorNetwork : PlaybackService.isNetworkError(error));
            notifyListeners("error", o);
        }
    };

    // True while the controller still reports the song the player has moved on from.
    private boolean stale() {
        if (expectId == null || controller == null) return false;
        MediaItem item = controller.getCurrentMediaItem();
        if (item != null && expectId.equals(item.mediaId)) {
            expectId = null;
            return false;
        }
        return true;
    }

    private JSObject base() {
        JSObject o = new JSObject();
        MediaItem item = controller != null ? controller.getCurrentMediaItem() : null;
        o.put("id", item != null ? item.mediaId : "");
        return o;
    }

    private void send() {
        if (controller == null || stale()) return;
        JSObject o = base();
        int state = controller.getPlaybackState();
        o.put("playing", controller.isPlaying());
        o.put("loading", state == Player.STATE_BUFFERING || (state == Player.STATE_IDLE && controller.getPlayWhenReady() && controller.getMediaItemCount() > 0));
        o.put("time", controller.getCurrentPosition() / 1000.0);
        long d = controller.getDuration();
        if (d > 0) o.put("duration", d / 1000.0);
        notifyListeners("state", o);
    }

    /* ---------- Calls from the page ---------- */

    // Streams the artist allows (https), songs stored on this phone (MediaStore)
    // and songs in Neevora's own Downloads folder.
    private boolean playable(String url) {
        if (url == null) return false;
        if (url.startsWith("https://") || url.startsWith("content://media/")) return true;
        // Neevora Originals built into the app (assets/public/media/…).
        if (url.startsWith("asset:///public/media/")) return !url.contains("..");
        if (!url.startsWith("file://")) return false;
        String path = url.substring("file://".length());
        String downloads = DownloadsPlugin.dir(getContext()).getAbsolutePath() + "/";
        return path.startsWith(downloads) && !path.contains("..");
    }

    private MediaItem item(PluginCall call) {
        String artwork = call.getString("artwork", "");
        String covers = "file://" + getContext().getCacheDir().getAbsolutePath() + "/";
        Uri art = artwork.startsWith("https://") || artwork.startsWith(covers) ? Uri.parse(artwork) : null;
        MediaMetadata meta = new MediaMetadata.Builder()
            .setTitle(call.getString("title", ""))
            .setArtist(call.getString("artist", ""))
            .setAlbumTitle(call.getString("album", "Neevora"))
            .setArtworkUri(art)
            .build();
        return new MediaItem.Builder().setMediaId(call.getString("id", "")).setUri(call.getString("url", "")).setMediaMetadata(meta).build();
    }

    @PluginMethod
    public void play(PluginCall call) {
        if (!playable(call.getString("url", ""))) {
            call.reject("Only https song addresses and songs on this phone can be played");
            return;
        }
        MediaItem item = item(call);
        float volume = call.getFloat("volume", 1f);
        float rate = call.getFloat("rate", 1f);
        withPlayer(() -> {
            endedSent = false;
            expectId = null;
            // (The service forgets any preloaded next song when a new one is set.)
            controller.setMediaItem(item);
            controller.setVolume(Math.max(0f, Math.min(1f, volume)));
            controller.setPlaybackSpeed(Math.max(0.25f, Math.min(3f, rate)));
            controller.prepare();
            controller.play();
            call.resolve();
        });
    }

    /* ---------- The next song, ready in advance (gapless / crossfade) ---------- */

    @PluginMethod
    public void preloadNext(PluginCall call) {
        if (!playable(call.getString("url", ""))) {
            call.reject("Only https song addresses and songs on this phone can be played");
            return;
        }
        MediaItem item = item(call);
        withPlayer(() -> {
            PlaybackService s = PlaybackService.get();
            if (s != null) s.preloadNext(item);
            call.resolve();
        });
    }

    @PluginMethod
    public void clearNext(PluginCall call) {
        main.post(() -> {
            PlaybackService s = PlaybackService.get();
            if (s != null) s.clearNext();
            call.resolve();
        });
    }

    @PluginMethod
    public void setTransition(PluginCall call) {
        double sec = call.getData().optDouble("crossfade", 0);
        PlaybackService.crossfadeSec = (float) Math.max(0, Math.min(12, Double.isNaN(sec) ? 0 : sec));
        main.post(() -> {
            PlaybackService s = PlaybackService.get();
            if (s != null) s.transitionChanged();
            JSObject o = new JSObject();
            o.put("crossfade", PlaybackService.crossfadeSec);
            call.resolve(o);
        });
    }

    // What Android's player is doing right now. Used when the page starts again
    // while the music kept playing (Android closed the page's process to free
    // memory): the page picks the song back up instead of starting over.
    @PluginMethod
    public void current(PluginCall call) {
        if (!PlaybackService.running()) {
            call.resolve(new JSObject()); // nothing playing: don't start the player just to ask
            return;
        }
        withPlayer(() -> {
            JSObject o = new JSObject();
            MediaItem item = controller.getCurrentMediaItem();
            if (item != null && controller.getMediaItemCount() > 0) {
                MediaMetadata m = controller.getMediaMetadata();
                int state = controller.getPlaybackState();
                o.put("id", item.mediaId);
                o.put("title", m.title != null ? m.title.toString() : "");
                o.put("artist", m.artist != null ? m.artist.toString() : "");
                o.put("playing", controller.isPlaying());
                o.put("loading", state == Player.STATE_BUFFERING);
                o.put("ended", state == Player.STATE_ENDED);
                PlaybackService svc = PlaybackService.get();
                o.put("standalone", svc != null && svc.isStandalone()); // the car or the alarm is playing
                o.put("time", controller.getCurrentPosition() / 1000.0);
                long d = controller.getDuration();
                if (d > 0) o.put("duration", d / 1000.0);
            }
            call.resolve(o);
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withPlayer(() -> {
            controller.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void resume(PluginCall call) {
        withPlayer(() -> {
            int state = controller.getPlaybackState();
            if (state == Player.STATE_IDLE) controller.prepare();
            if (state == Player.STATE_ENDED) {
                endedSent = false;
                controller.seekTo(0);
            }
            controller.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withPlayer(() -> {
            main.removeCallbacks(ticker);
            expectId = null;
            controller.stop();
            controller.clearMediaItems();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        double sec = call.getDouble("sec", 0.0);
        withPlayer(() -> {
            endedSent = false;
            controller.seekTo((long) (Math.max(0, sec) * 1000));
            call.resolve();
        });
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        float v = call.getFloat("volume", 1f);
        withPlayer(() -> {
            controller.setVolume(Math.max(0f, Math.min(1f, v)));
            call.resolve();
        });
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        float r = call.getFloat("rate", 1f);
        withPlayer(() -> {
            controller.setPlaybackSpeed(Math.max(0.25f, Math.min(3f, r)));
            call.resolve();
        });
    }

    /* ---------- Equalizer and bass boost (Android's own sound effects) ---------- */

    @PluginMethod
    public void setEq(PluginCall call) {
        JSArray list = call.getArray("gains", new JSArray());
        float[] gains = new float[SoundEffects.BANDS.length];
        for (int i = 0; i < gains.length; i++) {
            double g = list.optDouble(i, 0);
            gains[i] = (float) Math.max(-12, Math.min(12, Double.isNaN(g) ? 0 : g));
        }
        SoundEffects.set(gains, call.getFloat("bass", 0f));
        call.resolve(SoundEffects.info());
    }

    @PluginMethod
    public void eqInfo(PluginCall call) {
        call.resolve(SoundEffects.info());
    }

    // Smart volume balance: evens out loud and quiet songs (Android 9+).
    @PluginMethod
    public void setLeveling(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        JSObject o = new JSObject();
        o.put("supported", SoundEffects.setLeveling(on));
        o.put("on", on);
        call.resolve(o);
    }

    /* ---------- Network status and measured data usage ---------- */

    @PluginMethod
    public void network(PluginCall call) {
        call.resolve(networkState(getContext()));
    }

    // While a song loads: is data still arriving, how fast, and how much is ready.
    @PluginMethod
    public void loadInfo(PluginCall call) {
        withPlayer(() -> {
            JSObject o = new JSObject();
            o.put("bytesAgo", DataUsage.msSinceBytes());
            o.put("kbps", DataUsage.recentKbps());
            o.put("buffered", controller.getBufferedPosition() / 1000.0);
            o.put("time", controller.getCurrentPosition() / 1000.0);
            call.resolve(o);
        });
    }

    @PluginMethod
    public void usage(PluginCall call) {
        call.resolve(DataUsage.usage(getContext()));
    }

    @PluginMethod
    public void resetUsage(PluginCall call) {
        DataUsage.reset(getContext());
        call.resolve(DataUsage.usage(getContext()));
    }

    static JSObject networkState(Context ctx) {
        boolean connected = false;
        boolean wifi = false;
        boolean cellular = false;
        boolean metered = false;
        String type = "none";
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            NetworkCapabilities caps = n == null ? null : cm.getNetworkCapabilities(n);
            if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                connected = true;
                wifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                cellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR);
                metered = cm.isActiveNetworkMetered();
                type = wifi ? "wifi" : cellular ? "cellular" : caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ? "ethernet" : "other";
            }
        } catch (Throwable ignored) {
            // no answer from Android: report offline
        }
        JSObject o = new JSObject();
        o.put("connected", connected);
        o.put("wifi", wifi);
        o.put("cellular", cellular);
        o.put("metered", metered);
        o.put("type", type);
        return o;
    }

    // Android reports a burst of changes when switching networks: tell the page once things settle.
    private final Runnable networkChanged = () -> notifyListeners("network", networkState(getContext()));

    private void watchNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            netCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    changed();
                }

                @Override
                public void onLost(@NonNull Network network) {
                    changed();
                }

                @Override
                public void onCapabilitiesChanged(@NonNull Network network, @NonNull NetworkCapabilities caps) {
                    changed();
                }

                private void changed() {
                    main.removeCallbacks(networkChanged);
                    main.postDelayed(networkChanged, 500);
                }
            };
            cm.registerDefaultNetworkCallback(netCallback);
        } catch (Throwable t) {
            netCallback = null; // network() still answers when asked
        }
    }

    /* ---------- Music Time Capsules: a reminder when one is ready ---------- */

    @PluginMethod
    public void scheduleReminder(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("A reminder needs an id");
            return;
        }
        long at = (long) call.getData().optDouble("at", 0);
        CapsuleReminderWorker.schedule(getContext(), id, at, call.getString("title", ""), call.getString("text", ""), call.getString("kind", null), call.getString("url", null));
        call.resolve(new JSObject().put("scheduled", true));
    }

    @PluginMethod
    public void cancelReminder(PluginCall call) {
        String id = call.getString("id", "");
        if (id != null && !id.isEmpty()) CapsuleReminderWorker.cancel(getContext(), id);
        call.resolve(new JSObject().put("scheduled", false));
    }

    /* ---------- A short notice (Focus mode: "Time for a break") ---------- */

    @PluginMethod
    public void showNotice(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            call.resolve(new JSObject().put("shown", false));
            return;
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel("focus", "Focus mode", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Tells you when a focus session or break ends");
            nm.createNotificationChannel(ch);
        }
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent tap = open == null ? null : PendingIntent.getActivity(ctx, 7, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, "focus")
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle(call.getString("title", "Neevora"))
            .setContentText(call.getString("text", ""))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true);
        if (tap != null) b.setContentIntent(tap);
        nm.notify(4242, b.build());
        call.resolve(new JSObject().put("shown", true));
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(ticker);
        main.removeCallbacks(networkChanged);
        if (netCallback != null) {
            try {
                ((ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCallback);
            } catch (Throwable ignored) {
                // already gone
            }
            netCallback = null;
        }
        if (controller != null) {
            controller.removeListener(listener);
            controller.release();
            controller = null;
        }
        if (current == this) current = null;
    }
}
