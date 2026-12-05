package com.neevora.music;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.mediarouter.app.MediaRouteChooserDialog;
import androidx.mediarouter.app.MediaRouteControllerDialog;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.MediaStatus;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManager;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;
import java.util.concurrent.Executors;

/**
 * Cast to TV and speakers (Chromecast, Google TV, Nest speakers…).
 * The page picks a device (choose), then sends each song (load): the device
 * streams the song itself, so the phone can sleep. Only streams the device can
 * reach work (Audius, Neevora Originals, Community songs); YouTube songs and
 * songs stored on the phone stay on the phone.
 * Events: "session" { connected, device }, "status" { playing, loading, time, duration, ended }.
 */
@CapacitorPlugin(name = "NeevoraCast")
public class CastPlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private CastContext cast;
    private boolean ready = false;

    @Override
    public void load() {
        main.post(() -> {
            try {
                CastContext.getSharedInstance(getContext(), Executors.newSingleThreadExecutor()).addOnSuccessListener(ctx -> {
                    cast = ctx;
                    ready = true;
                    cast.getSessionManager().addSessionManagerListener(sessions, CastSession.class);
                    CastSession s = cast.getSessionManager().getCurrentCastSession();
                    if (s != null && s.isConnected()) attach(s);
                });
            } catch (Exception ignored) {
                // no Google Play services: casting isn't available on this phone
            }
        });
    }

    private RemoteMediaClient client() {
        CastSession s = cast != null ? cast.getSessionManager().getCurrentCastSession() : null;
        return s != null && s.isConnected() ? s.getRemoteMediaClient() : null;
    }

    private final RemoteMediaClient.Callback status = new RemoteMediaClient.Callback() {
        @Override
        public void onStatusUpdated() {
            sendStatus();
        }
    };

    private final RemoteMediaClient.ProgressListener progress = (at, dur) -> sendStatus();

    private void sendStatus() {
        RemoteMediaClient c = client();
        if (c == null) return;
        JSObject o = new JSObject();
        int state = c.getPlayerState();
        o.put("playing", state == MediaStatus.PLAYER_STATE_PLAYING);
        o.put("loading", state == MediaStatus.PLAYER_STATE_BUFFERING || state == MediaStatus.PLAYER_STATE_LOADING);
        o.put("time", c.getApproximateStreamPosition() / 1000.0);
        o.put("duration", c.getStreamDuration() / 1000.0);
        o.put("ended", state == MediaStatus.PLAYER_STATE_IDLE && c.getIdleReason() == MediaStatus.IDLE_REASON_FINISHED);
        o.put("error", state == MediaStatus.PLAYER_STATE_IDLE && c.getIdleReason() == MediaStatus.IDLE_REASON_ERROR);
        MediaInfo info = c.getMediaInfo();
        o.put("id", info != null && info.getCustomData() != null ? info.getCustomData().optString("id", "") : "");
        notifyListeners("status", o);
    }

    private void attach(CastSession s) {
        RemoteMediaClient c = s.getRemoteMediaClient();
        if (c != null) {
            c.registerCallback(status);
            c.addProgressListener(progress, 1000);
        }
        JSObject o = new JSObject();
        o.put("connected", true);
        o.put("device", s.getCastDevice() != null ? s.getCastDevice().getFriendlyName() : "TV");
        notifyListeners("session", o);
    }

    private final SessionManagerListener<CastSession> sessions = new SessionManagerListener<CastSession>() {
        @Override
        public void onSessionStarted(CastSession s, String id) {
            attach(s);
        }

        @Override
        public void onSessionResumed(CastSession s, boolean wasSuspended) {
            attach(s);
        }

        @Override
        public void onSessionEnded(CastSession s, int error) {
            JSObject o = new JSObject();
            o.put("connected", false);
            notifyListeners("session", o);
        }

        @Override
        public void onSessionStarting(CastSession s) {}

        @Override
        public void onSessionStartFailed(CastSession s, int error) {
            JSObject o = new JSObject();
            o.put("connected", false);
            o.put("failed", true);
            notifyListeners("session", o);
        }

        @Override
        public void onSessionEnding(CastSession s) {}

        @Override
        public void onSessionResuming(CastSession s, String id) {}

        @Override
        public void onSessionResumeFailed(CastSession s, int error) {}

        @Override
        public void onSessionSuspended(CastSession s, int reason) {}
    };

    @PluginMethod
    public void state(PluginCall call) {
        main.post(() -> {
            JSObject o = new JSObject();
            o.put("available", ready);
            CastSession s = cast != null ? cast.getSessionManager().getCurrentCastSession() : null;
            o.put("connected", s != null && s.isConnected());
            o.put("device", s != null && s.getCastDevice() != null ? s.getCastDevice().getFriendlyName() : null);
            call.resolve(o);
        });
    }

    // Pick a TV or speaker (or, while casting, see it and disconnect).
    @PluginMethod
    public void choose(PluginCall call) {
        main.post(() -> {
            if (!ready) {
                call.reject("Casting needs Google Play services");
                return;
            }
            try {
                if (client() != null) {
                    new MediaRouteControllerDialog(getActivity(), androidx.appcompat.R.style.Theme_AppCompat_Dialog).show();
                } else {
                    MediaRouteChooserDialog d = new MediaRouteChooserDialog(getActivity(), androidx.appcompat.R.style.Theme_AppCompat_Dialog);
                    d.setRouteSelector(cast.getMergedSelector());
                    d.show();
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't look for TVs and speakers");
            }
        });
    }

    @PluginMethod
    public void load(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://")) {
            call.reject("This song can't be cast");
            return;
        }
        main.post(() -> {
            RemoteMediaClient c = client();
            if (c == null) {
                call.reject("Not casting");
                return;
            }
            MediaMetadata meta = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK);
            meta.putString(MediaMetadata.KEY_TITLE, call.getString("title", ""));
            meta.putString(MediaMetadata.KEY_ARTIST, call.getString("artist", ""));
            meta.putString(MediaMetadata.KEY_ALBUM_TITLE, call.getString("album", "Neevora"));
            String art = call.getString("artwork", "");
            if (art.startsWith("https://")) meta.addImage(new WebImage(Uri.parse(art)));
            org.json.JSONObject custom = new org.json.JSONObject();
            try {
                custom.put("id", call.getString("id", ""));
            } catch (Exception ignored) {
                // no id
            }
            MediaInfo info = new MediaInfo.Builder(url)
                .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                .setContentType(call.getString("type", "audio/mpeg"))
                .setMetadata(meta)
                .setCustomData(custom)
                .build();
            long at = (long) (call.getDouble("position", 0.0) * 1000);
            c.load(new MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(call.getBoolean("autoplay", true)).setCurrentTime(at).build());
            call.resolve();
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        main.post(() -> {
            RemoteMediaClient c = client();
            if (c != null) c.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> {
            RemoteMediaClient c = client();
            if (c != null) c.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        long ms = (long) (call.getDouble("sec", 0.0) * 1000);
        main.post(() -> {
            RemoteMediaClient c = client();
            if (c != null) c.seek(new MediaSeekOptions.Builder().setPosition(ms).build());
            call.resolve();
        });
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        double v = Math.max(0, Math.min(1, call.getDouble("volume", 1.0)));
        main.post(() -> {
            try {
                CastSession s = cast != null ? cast.getSessionManager().getCurrentCastSession() : null;
                if (s != null && s.isConnected()) s.setVolume(v);
            } catch (Exception ignored) {
                // the device decides
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            RemoteMediaClient c = client();
            if (c != null) c.stop();
            call.resolve();
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        main.post(() -> {
            if (cast != null) cast.getSessionManager().endCurrentSession(true);
            call.resolve();
        });
    }
}
