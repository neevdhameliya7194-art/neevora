package com.neevora.music;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * In-app updates: downloads a new Neevora APK with Android's download manager
 * (progress shown in the app and in the notification), then opens Android's
 * installer. Android asks the listener once to allow Neevora to install updates.
 */
@CapacitorPlugin(name = "NeevoraUpdater")
public class UpdaterPlugin extends Plugin {

    private static final String UPDATE_HOST = "neevora.neevora.workers.dev";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private long downloadId = -1;

    private File apkFile(String version) {
        File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        return new File(dir, "Neevora-" + version.replaceAll("[^0-9.]", "") + ".apk");
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    // Neevora has drawn its first screen: let Android's launch screen go.
    @PluginMethod
    public void ready(PluginCall call) {
        MainActivity.webReady = true;
        call.resolve();
    }

    // Android 13+: ask to allow notifications (for "a new version is ready").
    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33
            && androidx.core.content.ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
            && getActivity() != null) {
            androidx.core.app.ActivityCompat.requestPermissions(getActivity(), new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 4202);
        }
        call.resolve();
    }

    // Whether this phone has a Wrapped to show (10+ plays this year): the
    // Wrapped notification (WrappedReminder) is only sent when it does.
    @PluginMethod
    public void setWrappedReady(PluginCall call) {
        WrappedReminder.setInfo(
            getContext(),
            Boolean.TRUE.equals(call.getBoolean("ready", false)),
            call.getInt("minutes", 0),
            call.getString("artist", ""),
            call.getString("year", ""),
            !Boolean.FALSE.equals(call.getBoolean("remind", true)),
            call.getString("newsSeen", "")
        );
        call.resolve();
    }

    // Check the cloud for a new version right now, in the background (testing).
    @PluginMethod
    public void checkInBackground(PluginCall call) {
        UpdateCheckWorker.checkNow(getContext());
        call.resolve();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", canInstall());
        call.resolve(r);
    }

    // Opens Android's "Install unknown apps" switch for Neevora.
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String version = call.getString("version", "new");
        // Updates come only from Neevora's own server (Android also refuses any
        // update not signed with Neevora's key).
        Uri parsed = url == null ? null : Uri.parse(url);
        if (parsed == null || !"https".equals(parsed.getScheme()) || !UPDATE_HOST.equals(parsed.getHost())) {
            call.reject("Bad update address");
            return;
        }
        File file = apkFile(version);
        if (file.exists()) file.delete();
        DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url))
            .setTitle("Neevora " + version)
            .setDescription("Downloading the Neevora update")
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationUri(Uri.fromFile(file));
        downloadId = dm.enqueue(req);
        watch(dm, downloadId, file);
        call.resolve();
    }

    private void watch(DownloadManager dm, long id, File file) {
        handler.postDelayed(() -> {
            if (id != downloadId) return;
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c == null || !c.moveToFirst()) {
                    send("failed", 0, "The download was cancelled");
                    return;
                }
                int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                int percent = total > 0 ? (int) Math.min(100, done * 100 / total) : 0;
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    send("downloaded", 100, null);
                    install(file);
                } else if (status == DownloadManager.STATUS_FAILED) {
                    send("failed", percent, "The download failed. Check your connection and try again.");
                } else {
                    send("downloading", percent, null);
                    watch(dm, id, file);
                }
            } catch (Exception e) {
                send("failed", 0, "The download failed. Check your connection and try again.");
            }
        }, 500);
    }

    private void install(File file) {
        if (!canInstall()) {
            send("needs-permission", 100, null);
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        send("installing", 100, null);
    }

    // After the listener allows installs: open the installer for the file already downloaded.
    @PluginMethod
    public void installDownloaded(PluginCall call) {
        File file = apkFile(call.getString("version", "new"));
        if (!file.exists()) {
            call.reject("Not downloaded yet");
            return;
        }
        install(file);
        call.resolve();
    }

    private void send(String state, int percent, String error) {
        JSObject d = new JSObject();
        d.put("state", state);
        d.put("percent", percent);
        if (error != null) d.put("error", error);
        notifyListeners("progress", d, true);
    }
}
