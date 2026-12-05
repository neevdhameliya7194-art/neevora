package com.neevora.music;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.os.Build;
import android.util.Rational;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Picture-in-picture for YouTube songs.
 * YouTube's player must stay visible while it plays, so when the listener
 * leaves Neevora during a YouTube song, the app shrinks into a small floating
 * video window instead of stopping. The web side turns this on only while a
 * YouTube song is playing (setEnabled), and is told when the window opens or
 * closes ("pipChange") so it can show just the video.
 */
@CapacitorPlugin(name = "NeevoraPip")
public class PipPlugin extends Plugin {

    static volatile boolean enabled = false;

    static PictureInPictureParams params(boolean autoEnter) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null;
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setAutoEnterEnabled(autoEnter); // Android 12+: smooth entry on Home / swipe up
            b.setSeamlessResizeEnabled(false);
        }
        return b.build();
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.runOnUiThread(() -> {
                try {
                    activity.setPictureInPictureParams(params(enabled));
                } catch (Exception ignored) {
                    // Picture-in-picture turned off for this app in Android settings
                }
            });
        }
        call.resolve();
    }

    /** Keeps the screen on (karaoke) or lets it sleep again. The web's wake lock isn't in the WebView. */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (on) activity.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject r = new JSObject();
        r.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O);
        call.resolve(r);
    }

    void modeChanged(boolean inPip) {
        JSObject data = new JSObject();
        data.put("pip", inPip);
        notifyListeners("pipChange", data, true);
    }
}
