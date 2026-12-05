package com.neevora.music;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.WebViewListener;
import java.util.ArrayList;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    // Set by the page once it's drawn (kept for compatibility; Android's launch
    // screen is not held, so the app appears as fast as possible).
    static volatile boolean webReady = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PipPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        registerPlugin(AudioPlugin.class);
        registerPlugin(LocalMusicPlugin.class);
        registerPlugin(VoicePlugin.class);
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(VaultPlugin.class);
        registerPlugin(TranslatePlugin.class);
        registerPlugin(SharePlugin.class);
        registerPlugin(DownloadsPlugin.class);
        registerPlugin(AlarmPlugin.class);
        registerPlugin(CastPlugin.class);
        super.onCreate(savedInstanceState);
        // Behind the web view while it starts: the same logo as the boot screen, never a blank screen.
        getWindow().setBackgroundDrawableResource(R.drawable.boot_window);
        // Android can close the web view's own process to free memory (common on
        // phones with little RAM while music plays in the background), or it can
        // crash. Left alone, that closes the whole app and the music with it.
        // Instead: keep the app and the music running, and start the page again.
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    restartPage();
                    return true; // handled: don't close the app
                }
            });
        }
        // Opened from one of Neevora's notifications: go to the page it's about.
        // Not when Android brings the app back after closing it in the background,
        // or when it's reopened from Recents: that would replay an old notification.
        Intent first = getIntent();
        if (savedInstanceState == null && first != null && (first.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            openPageFrom(first);
        }
        // Look for new versions every few hours, even when Neevora is closed.
        try {
            UpdateCheckWorker.schedule(getApplicationContext());
        } catch (Exception ignored) {
            // never stop the app from opening
        }
    }

    // Neevora's notifications (new releases, time capsules, Wrapped) carry the page to
    // open as the extra "neevora_open" (a "#/..." address inside the app).
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openPageFrom(intent);
    }

    // A secret only this phone's Neevora knows, put in its own notifications: another
    // app can't make Neevora open a page (join a room, add a playlist) by itself.
    static String openKey(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences("neevora_secure", Context.MODE_PRIVATE);
        String k = p.getString("open_key", null);
        if (k == null) {
            k = java.util.UUID.randomUUID().toString();
            p.edit().putString("open_key", k).apply();
        }
        return k;
    }

    private void openPageFrom(Intent intent) {
        String url = intent == null ? null : intent.getStringExtra("neevora_open");
        if (url == null || !url.matches("^#/[A-Za-z0-9/_?=&.%-]{0,200}$")) return;
        if (!openKey(this).equals(intent.getStringExtra("neevora_open_key"))) return;
        intent.removeExtra("neevora_open"); // once only (not again after a screen rotation)
        String js = "(function(){if(document.readyState!=='complete'||!document.querySelector('.route'))return false;location.hash=" + JSONObject.quote(url) + ";return true})()";
        Handler h = new Handler(Looper.getMainLooper());
        // The page may still be starting: try every half second, for up to 20 seconds.
        Runnable[] tryOpen = new Runnable[1];
        int[] tries = { 0 };
        tryOpen[0] = () -> {
            if (isFinishing() || isDestroyed() || getBridge() == null || getBridge().getWebView() == null) return;
            getBridge().getWebView().evaluateJavascript(js, (done) -> {
                if (!"true".equals(done) && ++tries[0] < 40) h.postDelayed(tryOpen[0], 500);
            });
        };
        h.postDelayed(tryOpen[0], 300);
    }

    // Times the page had to be started again; if it keeps failing straight away,
    // stop trying rather than loop (the music service stays up either way).
    private static final ArrayList<Long> restarts = new ArrayList<>();

    private void restartPage() {
        long now = SystemClock.elapsedRealtime();
        restarts.removeIf(t -> now - t > 60_000);
        restarts.add(now);
        if (restarts.size() > 3 || isFinishing() || isDestroyed()) {
            finish();
            return;
        }
        // The old web view is dead: take it off the screen right away, then build
        // the screen (and a fresh web view) again. The music service keeps playing,
        // and the page picks up the song it's on (player.js: NativeAudio.current).
        try {
            WebView dead = getBridge() != null ? getBridge().getWebView() : null;
            if (dead != null && dead.getParent() instanceof ViewGroup) ((ViewGroup) dead.getParent()).removeView(dead);
        } catch (Exception ignored) {
            // the screen is rebuilt below either way
        }
        new Handler(Looper.getMainLooper()).post(() -> {
            if (!isFinishing() && !isDestroyed()) recreate();
        });
    }

    // Android 8–11: enter picture-in-picture when the listener presses Home
    // during a YouTube song (Android 12+ does this itself via auto-enter).
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (PipPlugin.enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            try {
                enterPictureInPictureMode(PipPlugin.params(true));
            } catch (Exception ignored) {
                // turned off in Android settings
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        if (getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("NeevoraPip");
        if (handle != null && handle.getInstance() instanceof PipPlugin) ((PipPlugin) handle.getInstance()).modeChanged(inPip);
    }
}
