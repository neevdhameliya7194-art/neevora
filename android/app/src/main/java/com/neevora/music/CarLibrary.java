package com.neevora.music;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaConstants;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What Neevora shows in Android Auto, and what it plays from there with the
 * phone locked. Only things Android's own player may stream: songs the page
 * sent (NativeLibrary), free music from Audius (its artists allow apps to
 * stream it), podcast episodes from each show's public RSS feed, and songs
 * stored on the phone. YouTube songs are never here: they only play in
 * YouTube's own player, on the phone's screen.
 *
 * The car shows the first level as tabs:
 *   root
 *    ├ tab:home   Home: the page's lists (Recently played, Liked Songs, Downloads,
 *    │            Neevora Originals, playlists)   sec:<n> → songs lib:<n>:<k>
 *    ├ tab:free   Free music (Audius): aud:trending, aud:under, aud:genre:<genre>, aud:mood:<mood>
 *    ├ tab:pods   Podcasts: the ones followed in Neevora, then Top podcasts in India
 *    │            (Apple's chart)   pod:<feed hash> → its newest episodes
 *    └ tab:phone  On this phone: songs in Android's media library
 *   search:<words>   what the car's search (typed or spoken) found
 *
 * A song's id is "<its list's id>|<key>", so picking it plays its whole list
 * from there, and next / previous move through that list without the page.
 * (Home's songs keep their older "lib:<n>:<k>" ids.)
 *
 * Everything here may wait on the network or the phone's storage: call it on
 * a background thread (run()), never the main one.
 */
@OptIn(markerClass = UnstableApi.class)
final class CarLibrary {

    static final String ROOT = NativeLibrary.ROOT;
    static final String HOME = "tab:home";
    static final String FREE = "tab:free";
    static final String PODS = "tab:pods";
    static final String PHONE = "tab:phone";
    static final String SEARCH = "search:";

    private static final int LIST = MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM;
    private static final int GRID = MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM;

    // Audius genre names (as Audius spells them) and what the car calls them.
    private static final String[][] GENRES = {
        { "Lo-Fi", "Lo-fi" },
        { "Hip-Hop/Rap", "Hip-hop & rap" },
        { "Electronic", "Electronic" },
        { "Pop", "Pop" },
        { "R&B/Soul", "R&B & soul" },
        { "Acoustic", "Acoustic" },
        { "Ambient", "Ambient" },
        { "World", "World" },
        { "Devotional", "Devotional" },
    };
    private static final String[] MOODS = { "Peaceful", "Upbeat", "Energizing", "Romantic", "Easygoing", "Melancholy" };

    // "Play music on Neevora" and the like: no particular song asked for.
    private static final Set<String> ANYTHING = new HashSet<>(java.util.Arrays.asList("", "music", "some music", "songs", "some songs", "something", "anything", "my music", "my songs", "neevora", "a song"));

    private static final ExecutorService POOL = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "neevora-car");
        t.setDaemon(true);
        return t;
    });

    private CarLibrary() {}

    static void run(Runnable job) {
        POOL.execute(job);
    }

    /** A list to play, and where in it to start. */
    static final class Playlist {

        final List<MediaItem> items;
        final int start;

        Playlist(List<MediaItem> items, int start) {
            this.items = items;
            this.start = Math.max(0, Math.min(items.size() - 1, start));
        }
    }

    /* ---------- The root and its four tabs ---------- */

    static MediaItem root() {
        return folder(ROOT, "Neevora", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, null, GRID, LIST);
    }

    /** Sent with the root: search is supported; folders as a grid, songs as a list. */
    static Bundle rootExtras() {
        Bundle b = new Bundle();
        b.putBoolean("android.media.browse.SEARCH_SUPPORTED", true);
        b.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, GRID);
        b.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, LIST);
        return b;
    }

    private static List<MediaItem> tabs() {
        List<MediaItem> out = new ArrayList<>();
        out.add(folder(HOME, "Home", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, null, GRID, LIST));
        out.add(folder(FREE, "Free music", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS, null, LIST, LIST));
        out.add(folder(PODS, "Podcasts", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_PODCASTS, null, GRID, LIST));
        out.add(folder(PHONE, "On this phone", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, null, LIST, LIST));
        return out;
    }

    /** What's inside a folder (tab, list, podcast, search). */
    static List<MediaItem> children(Context c, String parent) throws Exception {
        if (parent == null) throw new IllegalArgumentException("No list");
        switch (parent) {
            case ROOT:
                return tabs();
            case HOME:
                return home(c);
            case FREE:
                return free();
            case PODS:
                return podcasts(c);
            case PHONE:
                return phone(c, null, PHONE, 500, null);
            default:
                break;
        }
        if (parent.startsWith("sec:")) return NativeLibrary.children(c, parent);
        if (parent.startsWith("aud:")) return audius(parent);
        if (parent.startsWith("pod:")) return episodes(c, parent);
        if (parent.startsWith(SEARCH)) return search(c, parent.substring(SEARCH.length()));
        throw new IllegalArgumentException("Unknown list " + parent);
    }

    /** One item by its id (folders too). */
    static MediaItem item(Context c, String id) throws Exception {
        if (ROOT.equals(id)) return root();
        for (MediaItem t : tabs()) if (t.mediaId.equals(id)) return t;
        if (id.startsWith("sec:")) return find(home(c), id);
        if (id.startsWith("aud:") && id.indexOf('|') < 0) return find(free(), id);
        if (id.startsWith("pod:") && id.indexOf('|') < 0) {
            CarNet.Podcast p = known(c, id.substring(4));
            if (p == null) throw new IllegalArgumentException("Unknown podcast");
            return podcastFolder(c, p, null);
        }
        if (id.startsWith(SEARCH) && id.indexOf('|') < 0) return folder(id, "Search results", null, null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED, null, GRID, LIST);
        Playlist p = listFor(c, id);
        return p.items.get(p.start);
    }

    /** The whole list a song belongs to, ready to play from that song (or a whole list by its id). */
    static Playlist listFor(Context c, String id) throws Exception {
        if (id.startsWith("lib:")) {
            List<MediaItem> list = NativeLibrary.sectionOf(c, id);
            if (list == null || list.isEmpty()) throw new IllegalArgumentException("That list is gone");
            return new Playlist(list, NativeLibrary.indexOf(id));
        }
        int bar = id.lastIndexOf('|');
        if (bar > 0) {
            List<MediaItem> list = playableOnly(children(c, id.substring(0, bar)));
            for (int i = 0; i < list.size(); i++) {
                if (list.get(i).mediaId.equals(id)) return new Playlist(list, i);
            }
            throw new IllegalArgumentException("That song isn't in its list any more");
        }
        return whole(c, id);
    }

    private static Playlist whole(Context c, String parent) throws Exception {
        List<MediaItem> list = playableOnly(children(c, parent));
        if (list.isEmpty()) throw new IllegalArgumentException("Nothing to play there");
        return new Playlist(list, 0);
    }

    /* ---------- Home: the page's lists ---------- */

    private static List<MediaItem> home(Context c) {
        List<MediaItem> out = new ArrayList<>();
        JSONArray all = NativeLibrary.sections(c);
        for (int i = 0; i < all.length(); i++) {
            JSONObject sec = all.optJSONObject(i);
            JSONArray items = sec != null ? sec.optJSONArray("items") : null;
            if (items == null || items.length() == 0) continue;
            String art = null;
            for (int k = 0; k < items.length() && art == null; k++) {
                JSONObject s = items.optJSONObject(k);
                String a = s != null ? s.optString("artwork", "") : "";
                if (a.startsWith("https://")) art = a;
            }
            int n = items.length();
            out.add(folder("sec:" + i, sec.optString("title", "Songs"), n + (n == 1 ? " song" : " songs"), art, MediaMetadata.MEDIA_TYPE_PLAYLIST, null, LIST, LIST));
        }
        return out;
    }

    /* ---------- Free music (Audius) ---------- */

    private static List<MediaItem> free() {
        List<MediaItem> out = new ArrayList<>();
        out.add(folder("aud:trending", "Trending this week", "Audius", null, MediaMetadata.MEDIA_TYPE_PLAYLIST, "Charts", LIST, LIST));
        out.add(folder("aud:under", "Underground trending", "New artists on Audius", null, MediaMetadata.MEDIA_TYPE_PLAYLIST, "Charts", LIST, LIST));
        for (String[] g : GENRES) out.add(folder("aud:genre:" + g[0], g[1], null, null, MediaMetadata.MEDIA_TYPE_GENRE, "Genres", LIST, LIST));
        for (String m : MOODS) out.add(folder("aud:mood:" + m, m, null, null, MediaMetadata.MEDIA_TYPE_PLAYLIST, "Moods", LIST, LIST));
        return out;
    }

    private static List<MediaItem> audius(String parent) throws Exception {
        String path;
        if (parent.equals("aud:trending")) path = "tracks/trending?time=week&limit=50";
        else if (parent.equals("aud:under")) path = "tracks/trending/underground?limit=50";
        else if (parent.startsWith("aud:genre:")) path = "tracks/trending?time=month&limit=50&genre=" + CarNet.enc(parent.substring(10));
        else if (parent.startsWith("aud:mood:")) {
            String m = parent.substring(9);
            path = "tracks/search?limit=50&query=" + CarNet.enc(m.toLowerCase(Locale.ROOT)) + "&mood=" + CarNet.enc(m);
        } else throw new IllegalArgumentException("Unknown list " + parent);
        List<MediaItem> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (CarNet.Track t : CarNet.audius(path)) {
            if (seen.add(t.id)) out.add(audiusItem(parent, "", t, null));
        }
        return out;
    }

    private static MediaItem audiusItem(String parent, String prefix, CarNet.Track t, @Nullable String group) {
        return playable(parent + "|" + prefix + t.id, t.url(), t.title, t.artist, "Audius", t.artwork, MediaMetadata.MEDIA_TYPE_MUSIC, group, t.durationMs);
    }

    /* ---------- Podcasts ---------- */

    private static List<CarNet.Podcast> followed(Context c) {
        List<CarNet.Podcast> out = new ArrayList<>();
        JSONArray list = NativeLibrary.podcasts(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            CarNet.Podcast p = o != null ? CarNet.Podcast.from(o) : null;
            if (p != null) out.add(p);
        }
        return out;
    }

    private static List<MediaItem> podcasts(Context c) throws Exception {
        List<MediaItem> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (CarNet.Podcast p : followed(c)) {
            if (seen.add(p.feed)) out.add(podcastFolder(c, p, "Following"));
        }
        try {
            for (CarNet.Podcast p : CarNet.topPodcasts()) {
                if (seen.add(p.feed)) out.add(podcastFolder(c, p, "Top podcasts in India"));
            }
        } catch (Exception e) {
            if (out.isEmpty()) throw e; // offline: just the ones followed
        }
        return out;
    }

    private static MediaItem podcastFolder(Context c, CarNet.Podcast p, @Nullable String group) {
        String hash = CarNet.hash(p.feed);
        remember(c, hash, p);
        return folder("pod:" + hash, p.title, p.author, p.artwork, MediaMetadata.MEDIA_TYPE_PODCAST, group, LIST, LIST);
    }

    private static List<MediaItem> episodes(Context c, String parent) throws Exception {
        CarNet.Podcast p = known(c, parent.substring(4));
        if (p == null) throw new IllegalArgumentException("Unknown podcast");
        CarNet.Feed f = CarNet.feed(p.feed, 50);
        String show = !f.title.isEmpty() ? f.title : p.title;
        List<MediaItem> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (CarNet.Episode e : f.episodes) {
            if (!seen.add(e.key)) continue;
            out.add(playable(parent + "|" + e.key, e.url, e.title, show, show, e.artwork != null ? e.artwork : p.artwork, MediaMetadata.MEDIA_TYPE_PODCAST_EPISODE, null, e.durationMs));
        }
        return out;
    }

    // Which feed a podcast id stands for, kept so a podcast picked in the car can
    // still be found after Android has closed and restarted Neevora.
    private static final String PREFS = "neevora_car";
    private static JSONObject podcastIds;

    private static synchronized JSONObject podcastIds(Context c) {
        if (podcastIds == null) {
            try {
                podcastIds = new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("podcasts", "{}"));
            } catch (Exception e) {
                podcastIds = new JSONObject();
            }
        }
        return podcastIds;
    }

    private static synchronized void remember(Context c, String hash, CarNet.Podcast p) {
        JSONObject ids = podcastIds(c);
        if (ids.has(hash)) return;
        try {
            ids.put(hash, p.toJson());
            // Keep the newest few hundred.
            Iterator<String> keys = ids.keys();
            List<String> old = new ArrayList<>();
            while (keys.hasNext()) old.add(keys.next());
            for (int i = 0; i < old.size() - 300; i++) ids.remove(old.get(i));
        } catch (Exception ignored) {
            return;
        }
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString("podcasts", ids.toString()).apply();
    }

    @Nullable
    private static synchronized CarNet.Podcast known(Context c, String hash) {
        JSONObject o = podcastIds(c).optJSONObject(hash);
        if (o != null) return CarNet.Podcast.from(o);
        for (CarNet.Podcast p : followed(c)) if (CarNet.hash(p.feed).equals(hash)) return p;
        return null;
    }

    /* ---------- On this phone (Android's media library) ---------- */

    static boolean canReadPhone(Context c) {
        String perm = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
        return ContextCompat.checkSelfPermission(c, perm) == PackageManager.PERMISSION_GRANTED;
    }

    // Newest first. Empty until the listener has let Neevora read their music
    // (asked the first time they open "On this phone" in the app).
    private static List<MediaItem> phone(Context c, @Nullable String like, String parent, int max, @Nullable String group) {
        List<MediaItem> out = new ArrayList<>();
        if (!canReadPhone(c)) return out;
        Uri songs = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        String where = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND duration >= 20000";
        String[] args = null;
        if (like != null) {
            where += " AND (title LIKE ? OR artist LIKE ? OR album LIKE ?)";
            String a = "%" + like + "%";
            args = new String[] { a, a, a };
        }
        try (Cursor cur = c.getContentResolver().query(songs, new String[] { "_id", "title", "artist", "album", "duration" }, where, args, "date_added DESC")) {
            while (cur != null && cur.moveToNext() && out.size() < max) {
                long id = cur.getLong(0);
                String artist = cur.getString(2);
                if (artist == null || "<unknown>".equals(artist)) artist = "";
                String title = cur.getString(1) == null ? "" : cur.getString(1);
                String album = cur.getString(3) == null ? "" : cur.getString(3);
                out.add(playable(parent + "|" + (like != null ? "P" : "") + id, ContentUris.withAppendedId(songs, id).toString(), title, artist, album, null, MediaMetadata.MEDIA_TYPE_MUSIC, group, cur.getLong(4)));
            }
        } catch (Exception e) {
            // permission taken back, or no media library: nothing to show
        }
        return out;
    }

    /* ---------- Search (typed in the car, or spoken) ---------- */

    /** Songs from the listener's lists and phone first, then Audius, then podcasts (as folders). */
    static List<MediaItem> search(Context c, String query) throws Exception {
        String q = query == null ? "" : query.trim();
        if (q.isEmpty()) return new ArrayList<>();
        String key = "search:" + q.toLowerCase(Locale.ROOT);
        List<MediaItem> hit = CarNet.peek(key);
        if (hit != null) return hit;

        String parent = SEARCH + q;
        String needle = norm(q);
        boolean online = AudioPlugin.networkState(c).optBoolean("connected", false);
        // The internet parts start now, while the phone looks through what it has.
        Future<List<CarNet.Track>> aud = online ? POOL.submit(() -> CarNet.audius("tracks/search?limit=25&query=" + CarNet.enc(q))) : null;
        Future<List<CarNet.Podcast>> pods = online ? POOL.submit(() -> CarNet.searchPodcasts(q)) : null;

        List<MediaItem> out = new ArrayList<>();
        Set<String> urls = new HashSet<>();

        // The listener's own lists (best matches first).
        List<Object[]> mine = new ArrayList<>();
        JSONArray all = NativeLibrary.sections(c);
        for (int i = 0; i < all.length(); i++) {
            JSONObject sec = all.optJSONObject(i);
            JSONArray items = sec != null ? sec.optJSONArray("items") : null;
            if (items == null) continue;
            for (int k = 0; k < items.length(); k++) {
                JSONObject s = items.optJSONObject(k);
                if (s == null) continue;
                int score = score(needle, s.optString("title", ""), s.optString("artist", ""));
                if (score > 0) mine.add(new Object[] { score, i, k, s });
            }
        }
        Collections.sort(mine, (a, b) -> (Integer) b[0] - (Integer) a[0]);
        for (Object[] m : mine) {
            JSONObject s = (JSONObject) m[3];
            if (!urls.add(s.optString("url", ""))) continue;
            MediaItem it = NativeLibrary.song(s, parent + "|L" + m[1] + "." + m[2]);
            out.add(withGroup(it, "Your library"));
            if (out.size() >= 30) break;
        }

        for (MediaItem m : phone(c, q, parent, 20, "On this phone")) {
            if (m.localConfiguration != null && urls.add(m.localConfiguration.uri.toString())) out.add(m);
        }

        boolean complete = online;
        if (aud != null) {
            try {
                for (CarNet.Track t : aud.get(12, TimeUnit.SECONDS)) {
                    if (urls.add(t.url())) out.add(audiusItem(parent, "A", t, "Free music"));
                }
            } catch (Exception e) {
                complete = false;
                aud.cancel(true);
            }
        }

        Set<String> feeds = new HashSet<>();
        for (CarNet.Podcast p : followed(c)) {
            if (norm(p.title).contains(needle) && feeds.add(p.feed)) out.add(podcastFolder(c, p, "Podcasts"));
        }
        if (pods != null) {
            try {
                for (CarNet.Podcast p : pods.get(12, TimeUnit.SECONDS)) {
                    if (feeds.add(p.feed)) out.add(podcastFolder(c, p, "Podcasts"));
                }
            } catch (Exception e) {
                complete = false;
                pods.cancel(true);
            }
        }
        // Kept for 10 minutes, so picking a result plays the same list the car showed.
        // (Not when the internet parts failed: the next search tries them again.)
        if (complete) CarNet.put(key, out);
        return out;
    }

    /** "Play <something> on Neevora": the best list for what was said. */
    static Playlist voice(Context c, @Nullable String query, @Nullable Bundle extras) throws Exception {
        String n = norm(query == null ? "" : query)
            .replaceAll("^(play|listen to|put on|start)\\s+", "")
            .replaceAll("\\s+(on|in|from|using|with)\\s+neevora$", "")
            .trim();
        if (ANYTHING.contains(n)) return anything(c, true);

        Playlist named = byName(c, n);
        if (named != null) return named;

        for (CarNet.Podcast p : followed(c)) {
            String t = norm(p.title);
            if (t.equals(n) || (n.length() >= 4 && t.contains(n))) {
                try {
                    return whole(c, podcastFolder(c, p, null).mediaId);
                } catch (Exception ignored) {
                    break; // offline: try the rest
                }
            }
        }

        List<MediaItem> found = search(c, n);
        List<MediaItem> songs = playableOnly(found);
        // "Play songs by <artist>": only that artist's songs, when there are some.
        String artist = extras != null ? extras.getString("android.intent.extra.artist") : null;
        if (artist != null && !artist.isEmpty()) {
            String a = norm(artist);
            List<MediaItem> by = new ArrayList<>();
            for (MediaItem m : songs) {
                CharSequence ar = m.mediaMetadata.artist;
                if (ar != null && norm(ar.toString()).contains(a)) by.add(m);
            }
            if (!by.isEmpty()) songs = by;
        }
        // A podcast named exactly (or nearly) wins over free music that merely shares a word,
        // but not over the listener's own songs.
        boolean own = false;
        for (MediaItem m : songs) {
            String key = m.mediaId.substring(m.mediaId.lastIndexOf('|') + 1);
            if (key.startsWith("L") || key.startsWith("P")) own = true;
        }
        if (!own) {
            for (MediaItem m : found) {
                if (!m.mediaId.startsWith("pod:") || m.mediaMetadata.title == null) continue;
                String t = norm(m.mediaMetadata.title.toString());
                if (t.equals(n) || (n.contains(" ") && t.contains(n))) {
                    try {
                        return whole(c, m.mediaId);
                    } catch (Exception ignored) {
                        break; // that feed failed: songs instead
                    }
                }
            }
        }
        if (!songs.isEmpty()) return new Playlist(songs, 0);
        for (MediaItem m : found) {
            if (!m.mediaId.startsWith("pod:")) continue;
            try {
                return whole(c, m.mediaId);
            } catch (Exception ignored) {
                // that feed failed: the next podcast
            }
        }
        throw new IllegalArgumentException("Nothing found for " + query);
    }

    // A list asked for by its name: "Liked songs", "Downloads", a playlist, a genre or mood.
    @Nullable
    private static Playlist byName(Context c, String n) throws Exception {
        String base = n.replaceAll("\\s+(music|songs|mix|playlist|list)$", "").replaceAll("^my\\s+", "");
        JSONArray all = NativeLibrary.sections(c);
        for (int i = 0; i < all.length(); i++) {
            JSONObject sec = all.optJSONObject(i);
            if (sec == null) continue;
            String t = norm(sec.optString("title", ""));
            String id = sec.optString("id", "");
            boolean hit = !t.isEmpty() && (t.equals(n) || t.equals(base) || n.equals(t + " playlist"));
            if ("liked".equals(id) && base.matches("(liked|liked songs|favou?rites?|loved|loved songs|likes)")) hit = true;
            if ("downloads".equals(id) && base.matches("(downloads?|downloaded|downloaded songs|offline)")) hit = true;
            if ("recent".equals(id) && base.matches("(recent|recently played|recent songs|last played)")) hit = true;
            if (hit) {
                List<MediaItem> list = NativeLibrary.children(c, "sec:" + i);
                if (!list.isEmpty()) return new Playlist(list, 0);
            }
        }
        if (base.matches("(songs )?(on|from) (this|my) phone|phone|local|local songs|this phone")) {
            List<MediaItem> list = phone(c, null, PHONE, 500, null);
            if (!list.isEmpty()) return new Playlist(list, 0);
        }
        String list = null;
        if (base.matches("(trending|top songs|top hits|charts|top charts|whats trending|popular)")) list = "aud:trending";
        for (String[] g : GENRES) if (base.equals(norm(g[0])) || base.equals(norm(g[1])) || base.replace(" ", "").equals(norm(g[0]).replace(" ", ""))) list = "aud:genre:" + g[0];
        for (String m : MOODS) if (base.equals(norm(m))) list = "aud:mood:" + m;
        if (list != null) {
            try {
                return whole(c, list);
            } catch (Exception ignored) {
                // offline: fall through to the search, which still looks at the phone
            }
        }
        return null;
    }

    // Nothing particular asked for: Recently played (or the first list there is),
    // else the phone's songs, else (when asked aloud) what's trending on Audius.
    static Playlist anything(Context c, boolean online) throws Exception {
        JSONArray all = NativeLibrary.sections(c);
        for (int i = 0; i < all.length(); i++) {
            List<MediaItem> list = NativeLibrary.children(c, "sec:" + i);
            if (!list.isEmpty()) return new Playlist(list, 0);
        }
        List<MediaItem> phone = phone(c, null, PHONE, 500, null);
        if (!phone.isEmpty()) return new Playlist(phone, 0);
        if (!online) throw new IllegalStateException("Nothing saved to play");
        return whole(c, "aud:trending");
    }

    /* ---------- Building items ---------- */

    private static MediaItem folder(String id, String title, @Nullable String subtitle, @Nullable String art, int type, @Nullable String group, int browsableStyle, int playableStyle) {
        Bundle x = new Bundle();
        // How the car lays out what's inside this folder.
        x.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, browsableStyle);
        x.putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, playableStyle);
        if (group != null) x.putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, group);
        MediaMetadata.Builder m = new MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false).setMediaType(type).setExtras(x);
        if (subtitle != null && !subtitle.isEmpty()) m.setSubtitle(subtitle).setArtist(subtitle);
        if (art != null && art.startsWith("https://")) m.setArtworkUri(Uri.parse(art));
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(m.build()).build();
    }

    private static MediaItem playable(String id, String uri, String title, String artist, String album, @Nullable String art, int type, @Nullable String group, long durationMs) {
        MediaMetadata.Builder m = new MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(artist)
            .setAlbumTitle(album)
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(type);
        if (art != null && art.startsWith("https://")) m.setArtworkUri(Uri.parse(art));
        if (durationMs > 0) m.setDurationMs(durationMs);
        if (group != null) {
            Bundle x = new Bundle();
            x.putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, group);
            m.setExtras(x);
        }
        return new MediaItem.Builder().setMediaId(id).setUri(uri).setMediaMetadata(m.build()).build();
    }

    private static MediaItem withGroup(MediaItem it, String group) {
        Bundle x = new Bundle();
        x.putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, group);
        return it.buildUpon().setMediaMetadata(it.mediaMetadata.buildUpon().setExtras(x).build()).build();
    }

    private static MediaItem find(List<MediaItem> list, String id) {
        for (MediaItem m : list) if (m.mediaId.equals(id)) return m;
        throw new IllegalArgumentException("Not found: " + id);
    }

    static List<MediaItem> playableOnly(List<MediaItem> list) {
        List<MediaItem> out = new ArrayList<>();
        for (MediaItem m : list) {
            if (Boolean.TRUE.equals(m.mediaMetadata.isPlayable) && m.localConfiguration != null) out.add(m);
        }
        return out;
    }

    /* ---------- Matching words ---------- */

    // Lower case, no accents, letters and digits only.
    static String norm(String s) {
        if (s == null) return "";
        String d = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return d.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    private static int score(String needle, String title, String artist) {
        if (needle.isEmpty()) return 0;
        String t = norm(title);
        String a = norm(artist);
        if (t.equals(needle)) return 100;
        if (t.startsWith(needle)) return 80;
        if (t.contains(needle)) return 60;
        if (a.equals(needle)) return 50;
        if (a.contains(needle)) return 40;
        String both = t + " " + a;
        if (both.contains(needle)) return 30;
        for (String w : needle.split(" ")) {
            if (!both.contains(w)) return 0;
        }
        return 20; // every word is there, in some order ("artist song")
    }
}
