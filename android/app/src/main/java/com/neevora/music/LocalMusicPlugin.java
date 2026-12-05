package com.neevora.music;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Songs stored on this phone (MP3, FLAC, M4A, OGG, WAV ...), read from
 * Android's media library. Nothing is copied or uploaded: Neevora plays the
 * files where they are, in its background player (PlaybackService), so they
 * work offline and with the screen off. Needs the listener's permission to
 * read music (asked the first time they open "On this phone").
 */
@CapacitorPlugin(
    name = "NeevoraLocal",
    permissions = {
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class LocalMusicPlugin extends Plugin {

    private static final int MAX_SONGS = 5000;
    private static final int MAX_COVERS = 400;

    private String alias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    private JSObject state() {
        PermissionState s = getPermissionState(alias());
        JSObject o = new JSObject();
        o.put("granted", s == PermissionState.GRANTED);
        o.put("state", s == null ? "prompt" : s.toString());
        return o;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) {
            call.resolve(state());
            return;
        }
        requestPermissionForAlias(alias(), call, "permissionDone");
    }

    @PermissionCallback
    private void permissionDone(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (getPermissionState(alias()) != PermissionState.GRANTED) {
            call.reject("Neevora needs permission to read the music on this phone", "permission");
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        Uri songs = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        boolean hasGenre = Build.VERSION.SDK_INT >= 30;
        String[] columns = hasGenre
            ? new String[] { "_id", "title", "artist", "album", "album_id", "duration", "mime_type", "_size", "date_added", "year", "genre" }
            : new String[] { "_id", "title", "artist", "album", "album_id", "duration", "mime_type", "_size", "date_added", "year" };
        // Music only (not ringtones or voice notes), at least 20 seconds long.
        String where = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND duration >= 20000";
        JSArray list = new JSArray();
        File coverDir = new File(getContext().getCacheDir(), "localart");
        coverDir.mkdirs();
        Map<Long, String> covers = new HashMap<>();
        int made = 0;
        try (Cursor c = cr.query(songs, columns, where, null, "date_added DESC")) {
            if (c == null) {
                call.reject("The phone's music library isn't available");
                return;
            }
            while (c.moveToNext() && list.length() < MAX_SONGS) {
                long id = c.getLong(0);
                long album = c.getLong(4);
                String artist = c.getString(2);
                if (artist == null || "<unknown>".equals(artist)) artist = "";
                JSObject s = new JSObject();
                s.put("id", String.valueOf(id));
                s.put("uri", ContentUris.withAppendedId(songs, id).toString());
                s.put("title", c.getString(1) == null ? "" : c.getString(1));
                s.put("artist", artist);
                s.put("album", c.getString(3) == null ? "" : c.getString(3));
                s.put("albumId", String.valueOf(album));
                s.put("duration", c.getLong(5));
                s.put("mime", c.getString(6) == null ? "" : c.getString(6));
                s.put("size", c.getLong(7));
                s.put("added", c.getLong(8) * 1000L);
                s.put("year", c.getInt(9) > 0 ? String.valueOf(c.getInt(9)) : "");
                if (hasGenre) s.put("genre", c.getString(10) == null ? "" : c.getString(10));

                // The album's cover, made once and kept in the app's cache.
                String art = covers.get(album);
                if (art == null && !covers.containsKey(album)) {
                    File f = new File(coverDir, album + ".jpg");
                    File none = new File(coverDir, album + ".none");
                    if (f.exists()) art = "file://" + f.getAbsolutePath();
                    else if (!none.exists() && Build.VERSION.SDK_INT >= 29 && made < MAX_COVERS) {
                        made++;
                        try {
                            Bitmap b = cr.loadThumbnail(ContentUris.withAppendedId(songs, id), new Size(320, 320), null);
                            try (FileOutputStream out = new FileOutputStream(f)) {
                                b.compress(Bitmap.CompressFormat.JPEG, 85, out);
                            }
                            art = "file://" + f.getAbsolutePath();
                        } catch (Exception e) {
                            try {
                                none.createNewFile(); // no cover in this file: don't try every time
                            } catch (Exception ignored) {
                                // cache not writable
                            }
                        }
                    }
                    covers.put(album, art);
                }
                if (art != null) s.put("art", art);
                list.put(s);
            }
        } catch (SecurityException e) {
            call.reject("Neevora needs permission to read the music on this phone", "permission");
            return;
        } catch (Exception e) {
            call.reject("Couldn't read the music on this phone");
            return;
        }
        JSObject o = new JSObject();
        o.put("songs", list);
        call.resolve(o);
    }
}
