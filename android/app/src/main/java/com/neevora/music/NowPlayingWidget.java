package com.neevora.music;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Home-screen widget: the song's cover, its name, and previous / play-pause /
 * next. It follows Neevora's player (PlaybackService.refreshWidget). With
 * nothing playing, tapping it opens Neevora.
 */
public class NowPlayingWidget extends AppWidgetProvider {

    static final String PLAY = "com.neevora.music.WIDGET_PLAY";
    static final String NEXT = "com.neevora.music.WIDGET_NEXT";
    static final String PREV = "com.neevora.music.WIDGET_PREV";

    private static final ExecutorService pool = Executors.newSingleThreadExecutor();
    private static String lastArt;
    private static Bitmap lastBitmap;
    private static String title;
    private static String artist;
    private static boolean playing;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        push(context, manager, ids);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String a = intent.getAction();
        if (!PLAY.equals(a) && !NEXT.equals(a) && !PREV.equals(a)) return;
        PlaybackService svc = PlaybackService.get();
        if (svc != null && svc.hasSong()) {
            svc.widgetCommand(PLAY.equals(a) ? "play" : NEXT.equals(a) ? "next" : "prev");
        } else {
            // The player has closed since: show "Tap to start listening" (its buttons open Neevora).
            update(context, null, null, null, false);
        }
    }

    /** The player changed: redraw every Neevora widget. */
    static void update(Context c, String t, String ar, Uri art, boolean isPlaying) {
        title = t;
        artist = ar;
        playing = isPlaying;
        String key = art != null ? art.toString() : null;
        if (key == null) {
            lastArt = null;
            lastBitmap = null;
        }
        redraw(c);
        if (key != null && !key.equals(lastArt)) {
            lastArt = key;
            pool.execute(() -> {
                Bitmap b = load(c, key);
                if (key.equals(lastArt)) {
                    lastBitmap = b;
                    new Handler(Looper.getMainLooper()).post(() -> redraw(c));
                }
            });
        }
    }

    private static void redraw(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, NowPlayingWidget.class));
        if (ids.length > 0) push(c, m, ids);
    }

    private static PendingIntent action(Context c, String a, int code) {
        Intent i = new Intent(c, NowPlayingWidget.class).setAction(a);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void push(Context c, AppWidgetManager m, int[] ids) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_now_playing);
        boolean has = title != null && !title.isEmpty();
        v.setTextViewText(R.id.widget_title, has ? title : "Neevora");
        v.setTextViewText(R.id.widget_artist, has ? (artist != null ? artist : "") : "Tap to start listening");
        if (lastBitmap != null) v.setImageViewBitmap(R.id.widget_art, lastBitmap);
        else v.setImageViewResource(R.id.widget_art, R.mipmap.ic_launcher);
        v.setImageViewResource(R.id.widget_play, playing ? R.drawable.widget_pause : R.drawable.widget_play);
        v.setContentDescription(R.id.widget_play, playing ? "Pause" : "Play");
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent openApp = open != null ? PendingIntent.getActivity(c, 14, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT) : null;
        boolean live = has && PlaybackService.get() != null;
        // Nothing loaded in the player: every button opens Neevora.
        v.setOnClickPendingIntent(R.id.widget_play, live || openApp == null ? action(c, PLAY, 11) : openApp);
        v.setOnClickPendingIntent(R.id.widget_next, live || openApp == null ? action(c, NEXT, 12) : openApp);
        v.setOnClickPendingIntent(R.id.widget_prev, live || openApp == null ? action(c, PREV, 13) : openApp);
        if (openApp != null) v.setOnClickPendingIntent(R.id.widget_info, openApp);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    private static Bitmap load(Context c, String uri) {
        try {
            InputStream in;
            HttpURLConnection con = null;
            if (uri.startsWith("https://")) {
                con = (HttpURLConnection) new URL(uri).openConnection();
                con.setConnectTimeout(8000);
                con.setReadTimeout(8000);
                in = con.getInputStream();
            } else {
                in = c.getContentResolver().openInputStream(Uri.parse(uri));
            }
            try {
                Bitmap b = BitmapFactory.decodeStream(in);
                if (b == null) return null;
                // Small: widgets have a size limit.
                int s = 240;
                return Bitmap.createScaledBitmap(b, s, s * b.getHeight() / Math.max(1, b.getWidth()), true);
            } finally {
                in.close();
                if (con != null) con.disconnect();
            }
        } catch (Exception e) {
            return null;
        }
    }
}
