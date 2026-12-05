package com.neevora.music;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Songs Android can play on its own, without the page: what Android Auto
 * shows when browsing (Recently played, Downloads, playlists…), and what the
 * wake-up alarm plays. The page sends this list (AudioPlugin.setLibrary)
 * whenever it changes; it's saved, so the car works even before Neevora has
 * been opened since the phone started.
 *
 * Each song: { id, url, title, artist, album, artwork }. Only addresses
 * Android's player may play (https streams the artist allows, songs on this
 * phone, Neevora's own Downloads). The page also sends the podcasts the
 * listener follows. What the car shows on top of this is in CarLibrary.
 */
final class NativeLibrary {

    static final String ROOT = "root";
    private static final String PREFS = "neevora_library";
    private static JSONArray cache;
    private static JSONArray podcasts;

    private NativeLibrary() {}

    static synchronized void save(Context c, JSONArray sections) {
        cache = sections;
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("sections", sections.toString()).apply();
    }

    static synchronized JSONArray sections(Context c) {
        if (cache == null) {
            SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            try {
                cache = new JSONArray(p.getString("sections", "[]"));
            } catch (Exception e) {
                cache = new JSONArray();
            }
        }
        return cache;
    }

    /** Podcasts the listener follows in Neevora: [{ id, title, author, artwork, feed }]. */
    static synchronized void savePodcasts(Context c, JSONArray list) {
        podcasts = list;
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("podcasts", list.toString()).apply();
    }

    static synchronized JSONArray podcasts(Context c) {
        if (podcasts == null) {
            try {
                podcasts = new JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("podcasts", "[]"));
            } catch (Exception e) {
                podcasts = new JSONArray();
            }
        }
        return podcasts;
    }

    static MediaItem folder(String id, String title) {
        return new MediaItem.Builder()
            .setMediaId(id)
            .setMediaMetadata(new MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS).build())
            .build();
    }

    static MediaItem root() {
        return folder(ROOT, "Neevora");
    }

    /** A song item; its id is "lib:<section>:<index>" so it can be found again. */
    static MediaItem song(JSONObject s, String mediaId) {
        String art = s.optString("artwork", "");
        MediaMetadata meta = new MediaMetadata.Builder()
            .setTitle(s.optString("title", ""))
            .setArtist(s.optString("artist", ""))
            .setAlbumTitle(s.optString("album", "Neevora"))
            .setArtworkUri(art.startsWith("https://") ? Uri.parse(art) : null)
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build();
        return new MediaItem.Builder().setMediaId(mediaId).setUri(s.optString("url", "")).setMediaMetadata(meta).build();
    }

    static List<MediaItem> children(Context c, String parentId) {
        List<MediaItem> out = new ArrayList<>();
        JSONArray all = sections(c);
        if (ROOT.equals(parentId)) {
            for (int i = 0; i < all.length(); i++) {
                JSONObject sec = all.optJSONObject(i);
                if (sec != null && sec.optJSONArray("items") != null && sec.optJSONArray("items").length() > 0) out.add(folder("sec:" + i, sec.optString("title", "Songs")));
            }
            return out;
        }
        if (parentId != null && parentId.startsWith("sec:")) {
            JSONObject sec = all.optJSONObject(parseInt(parentId.substring(4)));
            JSONArray items = sec != null ? sec.optJSONArray("items") : null;
            if (items != null) {
                String s = parentId.substring(4);
                for (int k = 0; k < items.length(); k++) {
                    JSONObject song = items.optJSONObject(k);
                    if (song != null) out.add(song(song, "lib:" + s + ":" + k));
                }
            }
        }
        return out;
    }

    /** The whole section a song belongs to, ready to play from that song. */
    static List<MediaItem> sectionOf(Context c, String mediaId) {
        if (mediaId == null || !mediaId.startsWith("lib:")) return null;
        String[] parts = mediaId.split(":");
        if (parts.length != 3) return null;
        return children(c, "sec:" + parts[1]);
    }

    static int indexOf(String mediaId) {
        String[] parts = mediaId.split(":");
        return parts.length == 3 ? parseInt(parts[2]) : 0;
    }

    static MediaItem find(Context c, String mediaId) {
        List<MediaItem> list = sectionOf(c, mediaId);
        if (list == null) return null;
        int i = indexOf(mediaId);
        return i >= 0 && i < list.size() ? list.get(i) : null;
    }

    private static int parseInt(String s) {
        try {
            return Integer.parseInt(s);
        } catch (Exception e) {
            return -1;
        }
    }
}
