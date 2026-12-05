package com.neevora.music;

import android.app.PendingIntent;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import java.util.ArrayList;
import java.util.List;

/**
 * Neevora's background music player (Android Media3).
 * Songs that their artists allow apps to stream (Audius, Community libraries)
 * play here instead of in the web view, so they keep playing with the screen
 * off and get the usual notification, lock-screen and Bluetooth controls.
 * The queue stays in the web page: next / previous from those controls are
 * passed to it (AudioPlugin "remote"), and it sends the next song here.
 * YouTube songs never play here; they stay in YouTube's own on-screen player.
 * Songs stored on the phone (MediaStore, content://) play here too.
 *
 * The page may also tell us the song that comes next (preloadNext), so it
 * starts with no gap: either appended to the playing ExoPlayer's playlist
 * (gapless), or prepared paused in a second, identical ExoPlayer that fades
 * in over the end of the current song (crossfade). The session follows
 * whichever player is playing (MediaSession.setPlayer).
 *
 * Android Auto browses and searches Neevora through this service too
 * (Library below, CarLibrary for what's in it). A list started from the car
 * (or the alarm, or "Play … on Neevora") plays here on its own: next /
 * previous move through Android's own playlist, a song that won't load is
 * skipped, and none of it needs the page or the screen.
 */
@OptIn(markerClass = UnstableApi.class)
public class PlaybackService extends MediaLibraryService {

    // Crossfade length in seconds (0 = gapless). Static so it outlives the service.
    static volatile float crossfadeSec = 0f;

    // The last playback error, classified here where the real cause is known
    // (the copy the page's MediaController gets loses the HTTP status).
    static volatile int lastErrorCode = 0;
    static volatile boolean lastErrorNetwork = false;
    static volatile long lastErrorAt = 0;

    private static PlaybackService instance;

    /** Is the background player running at all? (without starting it) */
    static boolean running() {
        return instance != null;
    }

    private static final AudioAttributes ATTRS = new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build();

    // Where the preloaded next song is waiting.
    private static final int NEXT_NONE = 0;
    private static final int NEXT_PLAYLIST = 1; // appended to the active player (gapless)
    private static final int NEXT_IDLE = 2; // prepared paused in the idle player (crossfade)

    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaLibrarySession session;

    // Playing on its own, without the page (Android Auto, the wake-up alarm, or
    // the page gone): next / previous move through Android's own playlist.
    private boolean standalone = false;
    private boolean pendingStandalone = false;
    // The wake-up alarm is sounding.
    private boolean alarmOn = false;
    private DefaultDataSource.Factory dataSource;
    private int audioSession;

    private ExoPlayer active; // the one in the session
    private ExoPlayer idle; // the spare one, built when a crossfade first needs it
    private SessionPlayer activeWrap;
    private SessionPlayer idleWrap;

    private MediaItem next;
    private int nextWhere = NEXT_NONE;
    private float pageVolume = 1f;

    private boolean fading = false;
    private ExoPlayer outgoing;
    private long fadeStart;
    private long fadeMs;

    /** The running service, if any (main thread only). */
    @Nullable
    static PlaybackService get() {
        return instance;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        DataUsage.init(this);
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setUserAgent("Neevora/" + BuildConfig.VERSION_NAME)
            .setAllowCrossProtocolRedirects(true)
            // Slow connections: wait longer before calling a connection dead.
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(25000)
            // Count what songs really download, for the data-usage page.
            .setTransferListener(new TransferListener() {
                @Override
                public void onTransferInitializing(@NonNull DataSource source, @NonNull DataSpec dataSpec, boolean isNetwork) {}

                @Override
                public void onTransferStart(@NonNull DataSource source, @NonNull DataSpec dataSpec, boolean isNetwork) {}

                @Override
                public void onBytesTransferred(@NonNull DataSource source, @NonNull DataSpec dataSpec, boolean isNetwork, int bytes) {
                    if (isNetwork) DataUsage.add(bytes);
                }

                @Override
                public void onTransferEnd(@NonNull DataSource source, @NonNull DataSpec dataSpec, boolean isNetwork) {}
            });
        dataSource = new DefaultDataSource.Factory(this, http);
        // A fixed audio session, so Android's equalizer and bass boost can follow the player
        // (both players share it, so the effects carry on through a crossfade).
        audioSession = ((AudioManager) getSystemService(AUDIO_SERVICE)).generateAudioSessionId();
        active = buildPlayer();
        activeWrap = new SessionPlayer(active);
        SoundEffects.attach(audioSession);

        // Tapping the notification opens Neevora.
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        MediaLibrarySession.Builder builder = new MediaLibrarySession.Builder(this, activeWrap, new Library()).setId("neevora");
        if (open != null) {
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            builder.setSessionActivity(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        session = builder.build();

        DefaultMediaNotificationProvider notifications = new DefaultMediaNotificationProvider.Builder(this).build();
        notifications.setSmallIcon(R.drawable.ic_stat_neevora);
        setMediaNotificationProvider(notifications);
        instance = this;
    }

    // Both players are built the same way, so either can be the one in the session.
    private ExoPlayer buildPlayer() {
        ExoPlayer exo = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSource)
                // A shaky connection: keep retrying a failed chunk instead of giving up.
                .setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy(10)))
            // Start after 1 s of sound (little internet: starts sooner), then keep up to
            // 3 minutes ahead so a weak patch of signal doesn't stop the song. Too slow
            // to keep up: longer stretches between pauses (SlowNetLoadControl).
            .setLoadControl(new SlowNetLoadControl(new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30000, 180000, 1000, 3000)
                .build()))
            // Pause for calls and other apps' sound; pause when headphones are unplugged.
            .setAudioAttributes(ATTRS, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();
        exo.setAudioSessionId(audioSession);
        exo.addListener(new Watch(exo));
        return exo;
    }

    @Override
    public MediaLibrarySession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    /* ---------- Android Auto (and other media browsers) ---------- */

    // The car's tabs, lists and search are in CarLibrary (Home is what the page
    // last sent: NativeLibrary). Picking a song there plays its whole list here,
    // on Android's own ("standalone"): next / previous move through that list
    // without the page, and it keeps going with the phone locked. The page is in
    // charge again as soon as it plays something itself.
    // Everything the car asks for is answered on a background thread
    // (CarLibrary.run); a failure becomes an error the car shows, never a crash.
    private final class Library implements MediaLibrarySession.Callback {

        // Who may do more than look. Media3 lets apps it can't vouch for only read
        // (what's playing, the library); Android itself, Neevora's own page and
        // apps with media-control access get everything. The car gets everything
        // too, so it can pick, play and skip: Android Auto, Android Automotive's
        // media screen, and the Google Assistant for "Play … on Neevora".
        // (Media3 checks a controller's package name against its app id.)
        @Override
        public ListenableFuture<MediaSession.ConnectionResult> onConnectAsync(MediaSession s, MediaSession.ControllerInfo c) {
            if (!c.isTrusted() && isCar(s, c)) {
                return Futures.immediateFuture(new MediaSession.ConnectionResult.AcceptedResultBuilder(s)
                    .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS)
                    .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS)
                    .build());
            }
            return MediaLibrarySession.Callback.super.onConnectAsync(s, c);
        }

        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(MediaLibrarySession s, MediaSession.ControllerInfo browser, @Nullable LibraryParams params) {
            if (!mayBrowse(s, browser)) return denied();
            LibraryParams root = new LibraryParams.Builder().setExtras(CarLibrary.rootExtras()).build();
            return Futures.immediateFuture(LibraryResult.ofItem(CarLibrary.root(), root));
        }

        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(MediaLibrarySession s, MediaSession.ControllerInfo browser, String parentId, int page, int pageSize, @Nullable LibraryParams params) {
            if (!mayBrowse(s, browser)) return denied();
            return answer(() -> LibraryResult.ofItemList(slice(CarLibrary.children(PlaybackService.this, parentId), page, pageSize), params));
        }

        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetItem(MediaLibrarySession s, MediaSession.ControllerInfo browser, String mediaId) {
            if (!mayBrowse(s, browser)) return denied();
            return answer(() -> LibraryResult.ofItem(CarLibrary.item(PlaybackService.this, mediaId), null));
        }

        // Search in the car: look now, tell the car how many were found, and it
        // asks for them (onGetSearchResult; the answer is kept for 10 minutes).
        @Override
        public ListenableFuture<LibraryResult<Void>> onSearch(MediaLibrarySession s, MediaSession.ControllerInfo browser, String query, @Nullable LibraryParams params) {
            if (!mayBrowse(s, browser)) return denied();
            CarLibrary.run(() -> {
                int found;
                try {
                    found = CarLibrary.search(PlaybackService.this, query).size();
                } catch (Throwable t) {
                    found = 0;
                }
                int count = found;
                main.post(() -> {
                    if (session != null) session.notifySearchResultChanged(browser, query, count, params);
                });
            });
            return Futures.immediateFuture(LibraryResult.ofVoid(params));
        }

        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(MediaLibrarySession s, MediaSession.ControllerInfo browser, String query, int page, int pageSize, @Nullable LibraryParams params) {
            if (!mayBrowse(s, browser)) return denied();
            return answer(() -> LibraryResult.ofItemList(slice(CarLibrary.search(PlaybackService.this, query), page, pageSize), params));
        }

        // Songs from the page arrive complete; songs picked in the car arrive as
        // ids, and spoken requests ("Play … on Neevora") as a search query.
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(MediaSession s, MediaSession.ControllerInfo controller, List<MediaItem> items) {
            if (complete(items)) return Futures.immediateFuture(items);
            return later(() -> {
                List<MediaItem> out = new ArrayList<>();
                for (MediaItem it : items) {
                    if (it.localConfiguration != null) out.add(it);
                    else if (spoken(it)) out.addAll(CarLibrary.voice(PlaybackService.this, it.requestMetadata.searchQuery, it.requestMetadata.extras).items);
                    else {
                        CarLibrary.Playlist p = CarLibrary.listFor(PlaybackService.this, it.mediaId);
                        out.add(p.items.get(p.start));
                    }
                }
                if (out.isEmpty()) throw new UnsupportedOperationException("nothing to play");
                return out;
            }, false);
        }

        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(MediaSession s, MediaSession.ControllerInfo controller, List<MediaItem> items, int startIndex, long startPositionMs) {
            if (complete(items)) {
                // From the page (or another app handing over whole songs).
                if (controller.getPackageName() != null && !controller.getPackageName().equals(getPackageName())) pendingStandalone = true;
                return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(items, startIndex, startPositionMs));
            }
            return later(() -> {
                if (items.size() == 1) {
                    MediaItem it = items.get(0);
                    // Spoken: the best list for what was said. Picked: that song's whole list, from it.
                    CarLibrary.Playlist p = spoken(it) ? CarLibrary.voice(PlaybackService.this, it.requestMetadata.searchQuery, it.requestMetadata.extras) : CarLibrary.listFor(PlaybackService.this, it.mediaId);
                    return new MediaSession.MediaItemsWithStartPosition(p.items, p.start, C.TIME_UNSET);
                }
                List<MediaItem> out = new ArrayList<>();
                for (MediaItem it : items) {
                    if (it.localConfiguration != null) out.add(it);
                    else {
                        CarLibrary.Playlist p = CarLibrary.listFor(PlaybackService.this, it.mediaId);
                        out.add(p.items.get(p.start));
                    }
                }
                return new MediaSession.MediaItemsWithStartPosition(out, Math.max(0, Math.min(out.size() - 1, startIndex)), startPositionMs);
            }, true);
        }

        // "Play" in the car or on Bluetooth with nothing loaded: Recently played
        // (or the first list there is), else the phone's songs.
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(MediaSession s, MediaSession.ControllerInfo controller, boolean isForPlayback) {
            return later(() -> {
                CarLibrary.Playlist p = CarLibrary.anything(PlaybackService.this, false);
                return new MediaSession.MediaItemsWithStartPosition(p.items, p.start, 0);
            }, true);
        }
    }

    private static final java.util.Set<String> ASSISTANTS = new java.util.HashSet<>(java.util.Arrays.asList(
        "com.google.android.googlequicksearchbox", // the Google app (Assistant, Gemini)
        "com.google.android.carassistant")); // the Assistant in cars with Google built in

    // Who may look through the library (recently played, liked songs, playlists):
    // Android itself and apps it trusts with media control, the car and the
    // Assistant, and Neevora. Any other app installed on the phone may not.
    private boolean mayBrowse(MediaSession s, MediaSession.ControllerInfo c) {
        return c.isTrusted() || isCar(s, c) || getPackageName().equals(c.getPackageName());
    }

    private static <T> ListenableFuture<LibraryResult<T>> denied() {
        return Futures.immediateFuture(LibraryResult.ofError(androidx.media3.session.SessionError.ERROR_PERMISSION_DENIED));
    }

    private static boolean isCar(MediaSession s, MediaSession.ControllerInfo c) {
        return s.isAutoCompanionController(c) || s.isAutomotiveController(c) || ASSISTANTS.contains(c.getPackageName());
    }

    // Every item is a whole song (address and all): nothing to look up.
    private static boolean complete(List<MediaItem> items) {
        for (MediaItem it : items) if (it.localConfiguration == null) return false;
        return true;
    }

    // A spoken request: a search query, or nothing at all ("play some music").
    private static boolean spoken(MediaItem it) {
        return it.requestMetadata.searchQuery != null || (it.mediaId.isEmpty() && it.requestMetadata.mediaUri == null);
    }

    private static ImmutableList<MediaItem> slice(List<MediaItem> all, int page, int pageSize) {
        long size = Math.max(1, pageSize);
        long from = Math.max(0, (long) page * size);
        long to = Math.min(all.size(), from + size);
        return from < to ? ImmutableList.copyOf(all.subList((int) from, (int) to)) : ImmutableList.of();
    }

    // A library answer worked out on a background thread; anything that goes wrong
    // becomes an error code (no connection: RESULT_ERROR_IO).
    private <T> ListenableFuture<LibraryResult<T>> answer(java.util.concurrent.Callable<LibraryResult<T>> job) {
        SettableFuture<LibraryResult<T>> f = SettableFuture.create();
        CarLibrary.run(() -> {
            try {
                f.set(job.call());
            } catch (IllegalArgumentException e) {
                f.set(LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE));
            } catch (java.io.IOException e) {
                f.set(LibraryResult.ofError(LibraryResult.RESULT_ERROR_IO));
            } catch (Throwable t) {
                android.util.Log.w("NeevoraCar", "Couldn't answer the car", t);
                f.set(LibraryResult.ofError(LibraryResult.RESULT_ERROR_UNKNOWN));
            }
        });
        return f;
    }

    // Songs for the player, worked out on a background thread. ownList: they
    // replace what's playing, so Android plays them on its own (standalone),
    // decided on the main thread just before the session sets them.
    private <T> ListenableFuture<T> later(java.util.concurrent.Callable<T> job, boolean ownList) {
        SettableFuture<T> f = SettableFuture.create();
        CarLibrary.run(() -> {
            try {
                T result = job.call();
                main.post(() -> {
                    if (ownList) pendingStandalone = true;
                    f.set(result);
                });
            } catch (Throwable t) {
                android.util.Log.w("NeevoraCar", "Nothing to play: " + t.getMessage());
                f.setException(t);
            }
        });
        return f;
    }

    /* ---------- Wake up to music (AlarmPlugin / AlarmReceiver) ---------- */

    static final String ACTION_ALARM = "com.neevora.music.ALARM";
    static final String ACTION_ALARM_STOP = "com.neevora.music.ALARM_STOP";
    static final String ACTION_ALARM_SNOOZE = "com.neevora.music.ALARM_SNOOZE";
    private static final int ALARM_NOTE = 4242;
    private static final AudioAttributes ALARM_ATTRS = new AudioAttributes.Builder().setUsage(C.USAGE_ALARM).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build();
    private long rampStart;
    private long rampMs;

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_ALARM.equals(action)) {
            startAlarm(intent.getBooleanExtra("test", false));
            return START_NOT_STICKY;
        }
        if (ACTION_ALARM_STOP.equals(action) || ACTION_ALARM_SNOOZE.equals(action)) {
            stopAlarm(ACTION_ALARM_SNOOZE.equals(action));
            return START_NOT_STICKY;
        }
        return super.onStartCommand(intent, flags, startId);
    }

    private Notification alarmNotification(String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel("alarm") == null) {
            NotificationChannel ch = new NotificationChannel("alarm", "Wake up to music", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Your music alarm, with Stop and Snooze");
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
        int pf = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, PlaybackService.class).setAction(ACTION_ALARM_STOP), pf);
        PendingIntent snooze = PendingIntent.getService(this, 2, new Intent(this, PlaybackService.class).setAction(ACTION_ALARM_SNOOZE), pf);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, "alarm")
            .setSmallIcon(R.drawable.ic_stat_neevora)
            .setContentTitle("Good morning ☀")
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true)
            .setDeleteIntent(stop)
            .addAction(0, "Stop", stop)
            .addAction(0, "Snooze 10 min", snooze);
        if (open != null) b.setContentIntent(PendingIntent.getActivity(this, 3, open, pf));
        return b.build();
    }

    private void startAlarm(boolean test) {
        Notification n = alarmNotification("Wake up to music");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ALARM_NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ALARM_NOTE, n);
        } catch (Exception ignored) {
            // not allowed right now: the music still tries to play
        }
        AlarmStore.Alarm a = AlarmStore.load(this);
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; i < a.songs.length(); i++) {
            org.json.JSONObject s = a.songs.optJSONObject(i);
            if (s != null) items.add(NativeLibrary.song(s, "alarm:" + i));
        }
        // The phone's own alarm sound if there are no songs (or they can't load).
        if (items.isEmpty()) items.add(toneItem());
        alarmOn = true;
        active.setAudioAttributes(ALARM_ATTRS, false);
        pendingStandalone = true;
        activeWrap.setMediaItems(items, 0, 0);
        active.setRepeatMode(Player.REPEAT_MODE_ALL);
        rampMs = a.gentle ? 60000 : 0;
        rampStart = SystemClock.elapsedRealtime();
        active.setVolume(rampMs > 0 ? 0.05f : 1f);
        active.prepare();
        active.play();
        if (rampMs > 0) main.post(ramp);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ALARM_NOTE, alarmNotification(items.get(0).mediaMetadata.title != null ? "Playing “" + items.get(0).mediaMetadata.title + "”" : "Wake up to music"));
        // Next time (repeating alarms), or turn a one-time alarm off.
        if (!test) AlarmStore.afterRing(this);
    }

    // The phone's own alarm sound, or Neevora's chime (built in, works offline).
    private MediaItem toneItem() {
        android.net.Uri phone = null;
        try {
            phone = android.media.RingtoneManager.getActualDefaultRingtoneUri(this, android.media.RingtoneManager.TYPE_ALARM);
        } catch (Exception ignored) {
            // no alarm sound set on this phone
        }
        return phone != null ? tone(phone, "alarm:tone") : chimeItem();
    }

    private MediaItem chimeItem() {
        return tone(androidx.media3.datasource.RawResourceDataSource.buildRawResourceUri(R.raw.neevora_chime), "alarm:chime");
    }

    private MediaItem tone(android.net.Uri uri, String id) {
        return new MediaItem.Builder()
            .setMediaId(id)
            .setUri(uri)
            .setMediaMetadata(new androidx.media3.common.MediaMetadata.Builder().setTitle("Alarm").setArtist("Neevora").build())
            .build();
    }

    // Gentle start: the volume rises over a minute.
    private final Runnable ramp = new Runnable() {
        @Override
        public void run() {
            if (!alarmOn) return;
            float t = (SystemClock.elapsedRealtime() - rampStart) / (float) Math.max(1, rampMs);
            active.setVolume(Math.min(1f, 0.05f + 0.95f * t));
            if (t < 1f) main.postDelayed(this, 500);
        }
    };

    private void stopAlarm(boolean snooze) {
        main.removeCallbacks(ramp);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ALARM_NOTE);
        if (!alarmOn) return;
        alarmOn = false;
        active.pause();
        active.setRepeatMode(Player.REPEAT_MODE_OFF);
        active.setVolume(pageVolume);
        active.setAudioAttributes(ATTRS, true);
        if (snooze) AlarmStore.snooze(this, 10);
        try {
            stopForeground(STOP_FOREGROUND_DETACH);
        } catch (Exception ignored) {
            // already stopped
        }
    }

    // A song in the alarm failed: the phone's alarm sound; if that fails too, Neevora's chime.
    private void alarmFallback() {
        if (!alarmOn) return;
        MediaItem now = active.getCurrentMediaItem();
        boolean wasTone = now != null && now.mediaId.startsWith("alarm:tone");
        boolean wasChime = now != null && now.mediaId.equals("alarm:chime");
        if (wasChime) return; // nothing left to try
        active.setMediaItem(wasTone ? chimeItem() : toneItem());
        active.setRepeatMode(Player.REPEAT_MODE_ONE);
        active.prepare();
        active.play();
    }

    /* ---------- Home-screen widget ---------- */

    void refreshWidget() {
        main.post(() -> {
            MediaItem item = active.getCurrentMediaItem();
            androidx.media3.common.MediaMetadata m = item != null ? active.getMediaMetadata() : null;
            NowPlayingWidget.update(this, m != null && m.title != null ? m.title.toString() : null, m != null && m.artist != null ? m.artist.toString() : null, m != null ? m.artworkUri : null, active.isPlaying() || (active.getPlayWhenReady() && active.getPlaybackState() == Player.STATE_BUFFERING));
        });
    }

    /** From the widget's buttons. */
    void widgetCommand(String what) {
        main.post(() -> {
            if (active.getMediaItemCount() == 0) return;
            switch (what) {
                case "play":
                    if (active.isPlaying()) activeWrap.pause();
                    else {
                        if (active.getPlaybackState() == Player.STATE_IDLE) active.prepare();
                        activeWrap.play();
                    }
                    break;
                case "next":
                    activeWrap.seekToNext();
                    break;
                case "prev":
                    activeWrap.seekToPrevious();
                    break;
                default:
                    break;
            }
        });
    }

    boolean hasSong() {
        return active != null && active.getMediaItemCount() > 0;
    }

    boolean isStandalone() {
        return standalone;
    }

    // Neevora was swiped away from recent apps: the queue went with it, so stop.
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (session != null) {
            Player p = session.getPlayer();
            p.pause();
            p.stop();
            p.clearMediaItems();
        }
        if (idle != null) {
            idle.stop();
            idle.clearMediaItems();
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        NowPlayingWidget.update(this, null, null, null, false); // the widget goes back to "Tap to start listening"
        main.removeCallbacksAndMessages(null);
        fading = false;
        DataUsage.flush();
        SoundEffects.release();
        if (session != null) {
            session.release();
            session = null;
        }
        active.release();
        if (idle != null) idle.release();
        super.onDestroy();
    }

    /* ---------- The song that comes next ---------- */

    /** The page's next song: get it ready now so it starts instantly. */
    void preloadNext(MediaItem item) {
        clearNext();
        if (active.getMediaItemCount() == 0) return; // nothing playing to follow
        next = item;
        if (crossfadeMs() > 0) prepareOnIdle();
        else appendToPlaylist();
        check();
    }

    /** Forget the preloaded song (the page's queue changed). */
    void clearNext() {
        if (nextWhere == NEXT_PLAYLIST) {
            int at = active.getCurrentMediaItemIndex();
            int count = active.getMediaItemCount();
            if (count > at + 1) active.removeMediaItems(at + 1, count);
        } else if (nextWhere == NEXT_IDLE && idle != null) {
            idle.stop();
            idle.clearMediaItems();
        }
        next = null;
        nextWhere = NEXT_NONE;
        main.removeCallbacks(checker);
    }

    /** The crossfade setting changed: move the waiting song if needed. */
    void transitionChanged() {
        check();
    }

    private long crossfadeMs() {
        return Math.round(Math.max(0f, Math.min(12f, crossfadeSec)) * 1000f);
    }

    private void appendToPlaylist() {
        active.addMediaItem(next);
        nextWhere = NEXT_PLAYLIST;
    }

    private void prepareOnIdle() {
        if (idle == null) {
            idle = buildPlayer();
            idleWrap = new SessionPlayer(idle);
        }
        idle.setPlayWhenReady(false);
        idle.setMediaItem(next);
        idle.setPlaybackParameters(active.getPlaybackParameters());
        // Loaded once this song has finished downloading (or 20 s before the fade):
        // on a weak connection the two songs don't share the little bandwidth there is.
        idlePrepared = false;
        nextWhere = NEXT_IDLE;
        prepareIdleWhenFree();
    }

    private boolean idlePrepared = false;

    private void prepareIdleWhenFree() {
        if (idlePrepared || nextWhere != NEXT_IDLE || idle == null) return;
        long dur = active.getDuration();
        boolean known = dur != C.TIME_UNSET && dur > 0;
        boolean downloaded = known && active.getBufferedPosition() >= dur - 1000;
        boolean soon = known && dur - active.getCurrentPosition() <= crossfadeMs() + 20000;
        if (!known || downloaded || soon) {
            idle.prepare();
            idlePrepared = true;
        }
    }

    // Gapless after all (no crossfade, a short song, or the preload failed).
    private void moveToPlaylist() {
        if (nextWhere != NEXT_IDLE) return;
        idle.stop();
        idle.clearMediaItems();
        appendToPlaylist();
    }

    // Every ~200 ms while playing: is it time to fade into the next song?
    private final Runnable checker = new Runnable() {
        @Override
        public void run() {
            check();
        }
    };

    private void check() {
        main.removeCallbacks(checker);
        if (next == null || fading) return;
        long fade = crossfadeMs();
        if (fade == 0) {
            moveToPlaylist();
            return;
        }
        if (nextWhere == NEXT_PLAYLIST) {
            // Crossfade was turned on after the song was queued gaplessly: move it over if there's time.
            int at = active.getCurrentMediaItemIndex();
            long dur = active.getDuration();
            if (at == active.getMediaItemCount() - 2 && dur != C.TIME_UNSET && dur - active.getCurrentPosition() > fade + 3000) {
                active.removeMediaItems(at + 1, active.getMediaItemCount());
                prepareOnIdle();
            } else {
                return;
            }
        }
        if (nextWhere != NEXT_IDLE) return;
        prepareIdleWhenFree();
        if (idle.getPlayerError() != null) {
            // It failed to load: let it fail in its turn, where the page hears about it.
            moveToPlaylist();
            return;
        }
        long dur = active.getDuration();
        if (dur != C.TIME_UNSET && dur > 0) {
            if (dur < fade * 2 + 5000) {
                moveToPlaylist(); // too short to crossfade nicely
                return;
            }
            if (active.isPlaying()) {
                float speed = Math.max(0.25f, active.getPlaybackParameters().speed);
                long remain = (long) ((dur - active.getCurrentPosition()) / speed);
                if (remain <= fade) {
                    if (idle.getPlaybackState() == Player.STATE_READY) {
                        startFade(Math.max(500, remain));
                        return;
                    }
                    if (remain < 1500) {
                        moveToPlaylist(); // not ready in time: no fade, but no gap either
                        return;
                    }
                }
            }
        }
        if (active.isPlaying()) main.postDelayed(checker, 200);
    }

    /* ---------- Crossfade ---------- */

    // Move the session to the idle player, fading (or cutting) over to it.
    private void swapToIdle(long fadeLength) {
        ExoPlayer old = active;
        ExoPlayer nw = idle;
        SessionPlayer nwWrap = idleWrap;
        String id = next.mediaId;
        next = null;
        nextWhere = NEXT_NONE;

        // Only the player in the session holds audio focus: the outgoing one lets go
        // first, and the new one takes it a moment later (each player handles focus on
        // its own thread, so asking at once could make the old one pause the new one).
        old.setAudioAttributes(ATTRS, false);
        nw.setAudioAttributes(ATTRS, false);
        nw.setPlaybackParameters(old.getPlaybackParameters());
        nw.setVolume(fadeLength > 0 ? 0f : pageVolume);
        nw.play();

        // Each ExoPlayer keeps its own wrapper; they just trade places.
        SessionPlayer oldWrap = activeWrap;
        active = nw;
        activeWrap = nwWrap;
        idle = old;
        idleWrap = oldWrap;
        AudioPlugin.advanced(id); // before the swap, so the page hears "advanced" first
        session.setPlayer(activeWrap);
        main.postDelayed(() -> {
            if (active == nw) nw.setAudioAttributes(ATTRS, true);
        }, 300);

        if (fadeLength > 0) {
            outgoing = old;
            fading = true;
            fadeStart = SystemClock.elapsedRealtime();
            fadeMs = fadeLength;
            main.post(fader);
        } else {
            retire(old);
        }
    }

    private void startFade(long length) {
        swapToIdle(length);
    }

    // Equal-power fade: the two volumes always add up to the same loudness.
    private final Runnable fader = new Runnable() {
        @Override
        public void run() {
            if (!fading) return;
            float t = (SystemClock.elapsedRealtime() - fadeStart) / (float) fadeMs;
            if (t >= 1f) {
                endFade();
                return;
            }
            double a = t * Math.PI / 2;
            active.setVolume((float) (pageVolume * Math.sin(a)));
            outgoing.setVolume((float) (pageVolume * Math.cos(a)));
            main.postDelayed(this, 50);
        }
    };

    /** Finish (or cancel) a fade: the old song stops, the new one at the page's volume. */
    void endFade() {
        if (!fading) return;
        fading = false;
        main.removeCallbacks(fader);
        ExoPlayer old = outgoing;
        outgoing = null;
        if (old != null) retire(old);
        active.setVolume(pageVolume);
        if (active.isPlaying()) check();
    }

    private void retire(ExoPlayer p) {
        p.setPlayWhenReady(false);
        p.stop();
        p.clearMediaItems();
        p.setVolume(1f);
    }

    /* ---------- What each player reports ---------- */

    private final class Watch implements Player.Listener {

        private final ExoPlayer p;

        Watch(ExoPlayer p) {
            this.p = p;
        }

        @Override
        public void onIsPlayingChanged(boolean playing) {
            if (p == active && playing) skipped = 0;
            if (p == active && playing && next != null) check();
            if (p == active) refreshWidget();
        }

        @Override
        public void onMediaMetadataChanged(@NonNull androidx.media3.common.MediaMetadata m) {
            if (p == active) refreshWidget();
        }

        @Override
        public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
            // Gapless: ExoPlayer moved on to the appended song by itself.
            if (p != active || reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || nextWhere != NEXT_PLAYLIST || item == null) return;
            String id = item.mediaId;
            next = null;
            nextWhere = NEXT_NONE;
            AudioPlugin.advanced(id);
            // The finished song stays in the playlist until we tidy it away.
            main.post(() -> {
                if (p != active) return;
                int at = p.getCurrentMediaItemIndex();
                if (at > 0) p.removeMediaItems(0, at);
            });
        }

        @Override
        public void onPlaybackStateChanged(int state) {
            if (state != Player.STATE_ENDED) return;
            if (fading && p == outgoing) {
                endFade(); // the old song ran out before the fade did
            } else if (p == active && nextWhere == NEXT_IDLE && next != null) {
                // Ended without a fade (length unknown, or too late): cut straight over.
                if (idle.getPlayerError() == null) {
                    if (!idlePrepared) {
                        idle.prepare();
                        idlePrepared = true;
                    }
                    swapToIdle(0);
                } else {
                    MediaItem item = next;
                    next = null;
                    nextWhere = NEXT_NONE;
                    idle.stop();
                    idle.clearMediaItems();
                    AudioPlugin.advanced(item.mediaId);
                    active.setMediaItem(item);
                    active.prepare();
                    active.play();
                }
            }
        }

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            // Something paused the fading-out song (headphones unplugged, a call): finish now.
            if (fading && p == outgoing && !playWhenReady) endFade();
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (p != active) return; // a failed preload is dealt with in check()
            if (alarmOn) main.post(PlaybackService.this::alarmFallback); // never a silent alarm
            else if (standalone) main.post(PlaybackService.this::skipBroken);
            lastErrorCode = error.errorCode;
            lastErrorNetwork = isNetworkError(error);
            lastErrorAt = SystemClock.elapsedRealtime();
        }
    }

    // Playing on its own (the car): a song that won't load (taken down, no
    // signal for a moment) is skipped, like other music apps do. After 5 in a
    // row it stops, so a lost connection doesn't run through the whole list.
    private int skipped = 0;

    private void skipBroken() {
        if (!standalone || alarmOn || active.getPlayerError() == null) return;
        if (skipped >= 5 || active.getNextMediaItemIndex() == C.INDEX_UNSET) return;
        skipped++;
        active.seekToNextMediaItem();
        active.prepare();
        active.play();
    }

    /** True when the error is the connection's fault (worth retrying when back online). */
    static boolean isNetworkError(PlaybackException e) {
        switch (e.errorCode) {
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED:
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT:
            case PlaybackException.ERROR_CODE_TIMEOUT:
            case PlaybackException.ERROR_CODE_IO_UNSPECIFIED:
                return true;
            case PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS:
                // A server error (5xx) is temporary; 403/404 are not.
                Throwable c = e.getCause();
                while (c != null) {
                    if (c instanceof HttpDataSource.InvalidResponseCodeException) return ((HttpDataSource.InvalidResponseCodeException) c).responseCode >= 500;
                    String m = c.getMessage();
                    if (m != null && m.matches("(?s).*Response code: 5\\d\\d.*")) return true;
                    c = c.getCause();
                }
                return false;
            default:
                return false;
        }
    }

    /* ---------- The player the session (and so the page) talks to ---------- */

    // Shows next / previous buttons and hands them to the page's queue; keeps the
    // preloaded song and any fade in step with what the page asks for.
    private final class SessionPlayer extends ForwardingPlayer {

        final ExoPlayer exo;

        SessionPlayer(ExoPlayer exo) {
            super(exo);
            this.exo = exo;
        }

        @Override
        public Player.Commands getAvailableCommands() {
            return super.getAvailableCommands().buildUpon()
                .addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                .build();
        }

        @Override
        public boolean isCommandAvailable(int command) {
            return getAvailableCommands().contains(command);
        }

        // Next: the page's queue decides, unless Android is playing on its own
        // (the car, the alarm), or the page isn't there to ask.
        @Override
        public void seekToNext() {
            if (standalone || !AudioPlugin.listening()) super.seekToNextMediaItem();
            else AudioPlugin.remote("next");
        }

        @Override
        public void seekToNextMediaItem() {
            seekToNext();
        }

        // Previous: back to the start of the song if it's a few seconds in
        // (decided here, where the position is exact), else the previous song.
        @Override
        public void seekToPrevious() {
            previous();
        }

        @Override
        public void seekToPreviousMediaItem() {
            previous();
        }

        private void previous() {
            if (getCurrentPosition() > 3000) seekTo(0);
            else if (standalone || !AudioPlugin.listening()) super.seekToPreviousMediaItem();
            else AudioPlugin.remote("prev");
        }

        @Override
        public boolean hasNextMediaItem() {
            return true;
        }

        @Override
        public boolean hasPreviousMediaItem() {
            return true;
        }

        // A new song: any fade and preloaded song are forgotten. From the page
        // (not the car or the alarm), the page's queue is in charge again.
        private void newSong() {
            endFade();
            clearNext();
            standalone = pendingStandalone;
            pendingStandalone = false;
            if (!standalone && alarmOn) {
                alarmOn = false;
                main.removeCallbacks(ramp);
                ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ALARM_NOTE);
                exo.setRepeatMode(Player.REPEAT_MODE_OFF);
                exo.setAudioAttributes(ATTRS, true);
            }
        }

        @Override
        public void setMediaItem(@NonNull MediaItem mediaItem) {
            newSong();
            super.setMediaItem(mediaItem);
        }

        @Override
        public void setMediaItem(@NonNull MediaItem mediaItem, boolean resetPosition) {
            newSong();
            super.setMediaItem(mediaItem, resetPosition);
        }

        @Override
        public void setMediaItem(@NonNull MediaItem mediaItem, long startPositionMs) {
            newSong();
            super.setMediaItem(mediaItem, startPositionMs);
        }

        @Override
        public void setMediaItems(@NonNull List<MediaItem> mediaItems) {
            newSong();
            super.setMediaItems(mediaItems);
        }

        @Override
        public void setMediaItems(@NonNull List<MediaItem> mediaItems, boolean resetPosition) {
            newSong();
            super.setMediaItems(mediaItems, resetPosition);
        }

        @Override
        public void setMediaItems(@NonNull List<MediaItem> mediaItems, int startIndex, long startPositionMs) {
            newSong();
            super.setMediaItems(mediaItems, startIndex, startPositionMs);
        }

        @Override
        public void stop() {
            newSong();
            super.stop();
        }

        @Override
        public void clearMediaItems() {
            newSong();
            super.clearMediaItems();
        }

        // Pause or seek during a fade: cancel it (old song stops, new one at full volume).
        @Override
        public void pause() {
            endFade();
            super.pause();
        }

        @Override
        public void setPlayWhenReady(boolean playWhenReady) {
            if (!playWhenReady) endFade();
            super.setPlayWhenReady(playWhenReady);
        }

        @Override
        public void seekTo(long positionMs) {
            endFade();
            super.seekTo(positionMs);
        }

        @Override
        public void seekTo(int mediaItemIndex, long positionMs) {
            endFade();
            super.seekTo(mediaItemIndex, positionMs);
        }

        @Override
        public void seekToDefaultPosition() {
            endFade();
            super.seekToDefaultPosition();
        }

        @Override
        public void seekToDefaultPosition(int mediaItemIndex) {
            endFade();
            super.seekToDefaultPosition(mediaItemIndex);
        }

        @Override
        public void seekBack() {
            endFade();
            super.seekBack();
        }

        @Override
        public void seekForward() {
            endFade();
            super.seekForward();
        }

        // The page's volume; during a fade it's where the new song is heading.
        @Override
        public void setVolume(float volume) {
            pageVolume = Math.max(0f, Math.min(1f, volume));
            if (!fading) super.setVolume(pageVolume);
        }
    }
}
