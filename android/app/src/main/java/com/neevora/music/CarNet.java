package com.neevora.music;

import android.util.Xml;
import androidx.annotation.Nullable;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.xmlpull.v1.XmlPullParser;

/**
 * The bit of internet Android Auto needs while the page isn't there: free
 * music from Audius (its artists allow apps to stream it), podcast charts and
 * search from Apple's free directory, and podcast episodes read from each
 * show's own RSS feed (published for anyone to play).
 *
 * Never on the main thread: every call here waits on the network (8–12 s at
 * most). Answers are kept for 10 minutes; with no connection the last answer
 * is used if there is one, otherwise the call fails and the car says so.
 * https only (Android blocks plain http for this app anyway).
 */
final class CarNet {

    static final long FRESH_MS = 10 * 60 * 1000L;
    private static final int CONNECT_MS = 8000;
    private static final int READ_MS = 12000;
    private static final int MAX_BYTES = 3 * 1024 * 1024;
    static final String AUDIUS = "https://api.audius.co/v1/";

    private CarNet() {}

    /* ---------- A small cache (shared by everything the car asks for) ---------- */

    private static final class Kept {

        final long at;
        final Object value;

        Kept(long at, Object value) {
            this.at = at;
            this.value = value;
        }
    }

    private static final Map<String, Kept> cache = new LinkedHashMap<String, Kept>(32, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Kept> eldest) {
            return size() > 80;
        }
    };

    interface Loader<T> {
        T load() throws Exception;
    }

    /** A fresh copy if there is one; else load it; if that fails, the old copy, else the error. */
    @SuppressWarnings("unchecked")
    static <T> T cached(String key, Loader<T> loader) throws Exception {
        Kept e;
        synchronized (cache) {
            e = cache.get(key);
        }
        long now = System.currentTimeMillis();
        if (e != null && now - e.at < FRESH_MS) return (T) e.value;
        try {
            T v = loader.load();
            put(key, v);
            return v;
        } catch (Exception ex) {
            if (e != null) return (T) e.value;
            throw ex;
        }
    }

    /** Only a fresh copy (or null). */
    @Nullable
    @SuppressWarnings("unchecked")
    static <T> T peek(String key) {
        synchronized (cache) {
            Kept e = cache.get(key);
            return e != null && System.currentTimeMillis() - e.at < FRESH_MS ? (T) e.value : null;
        }
    }

    static void put(String key, Object value) {
        synchronized (cache) {
            cache.put(key, new Kept(System.currentTimeMillis(), value));
        }
    }

    /* ---------- Fetching ---------- */

    private static HttpURLConnection open(String url) throws IOException {
        if (url == null || !url.startsWith("https://")) throw new IOException("https only");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(CONNECT_MS);
        c.setReadTimeout(READ_MS);
        c.setInstanceFollowRedirects(true); // https to https only (Android won't follow to http)
        c.setRequestProperty("User-Agent", "Neevora/" + BuildConfig.VERSION_NAME + " (Android)");
        int code = c.getResponseCode();
        if (code != 200) {
            c.disconnect();
            throw new IOException("HTTP " + code + " from " + new URL(url).getHost());
        }
        return c;
    }

    static String text(String url) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BYTES) throw new IOException("Answer too big");
            }
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    static String enc(String s) {
        try {
            return URLEncoder.encode(s == null ? "" : s, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    /** A short, stable name for a long string (podcast feeds, episode guids). */
    static String hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-1").digest((s == null ? "" : s).getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < 6; i++) b.append(String.format(Locale.ROOT, "%02x", d[i]));
            return b.toString();
        } catch (Exception e) {
            return Integer.toHexString(s == null ? 0 : s.hashCode());
        }
    }

    /** http:// addresses tried as https:// (most podcast hosts serve both). */
    @Nullable
    static String https(@Nullable String url) {
        if (url == null) return null;
        url = url.trim();
        if (url.startsWith("http://")) return "https://" + url.substring(7);
        return url.startsWith("https://") ? url : null;
    }

    /* ---------- Audius ---------- */

    /** A track Android's player may stream (or null): the artist allows it and it isn't gated. */
    static final class Track {

        String id;
        String title;
        String artist;
        String artwork;
        long durationMs;

        String url() {
            return AUDIUS + "tracks/" + enc(id) + "/stream?app_name=NEEVORA";
        }
    }

    /** path is e.g. "tracks/trending?time=week&limit=50". */
    static List<Track> audius(String path) throws Exception {
        String url = AUDIUS + path + (path.contains("?") ? "&" : "?") + "app_name=NEEVORA";
        return cached(url, () -> {
            JSONArray data = new JSONObject(text(url)).optJSONArray("data");
            List<Track> out = new ArrayList<>();
            if (data == null) return out;
            for (int i = 0; i < data.length(); i++) {
                JSONObject t = data.optJSONObject(i);
                if (t == null || t.optString("id", "").isEmpty()) continue;
                if (!t.optBoolean("is_streamable", true) || t.optBoolean("is_stream_gated", false) || t.optBoolean("is_delete", false)) continue;
                JSONObject access = t.optJSONObject("access");
                if (access != null && !access.optBoolean("stream", true)) continue;
                Track k = new Track();
                k.id = t.optString("id");
                k.title = t.optString("title", "");
                JSONObject user = t.optJSONObject("user");
                k.artist = user != null ? user.optString("name", "") : "";
                JSONObject art = t.optJSONObject("artwork");
                String a = art != null ? art.optString("480x480", art.optString("150x150", "")) : "";
                k.artwork = a.startsWith("https://") ? a : null;
                k.durationMs = t.optLong("duration", 0) * 1000L;
                out.add(k);
            }
            return out;
        });
    }

    /* ---------- Podcasts (Apple's free directory) ---------- */

    static final class Podcast {

        String feed;
        String title;
        String author;
        String artwork;

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("feed", feed);
                o.put("title", title);
                o.put("author", author == null ? "" : author);
                o.put("artwork", artwork == null ? "" : artwork);
            } catch (Exception ignored) {
                // plain strings: can't fail
            }
            return o;
        }

        static Podcast from(JSONObject o) {
            Podcast p = new Podcast();
            p.feed = https(o.optString("feed", ""));
            p.title = o.optString("title", "");
            p.author = o.optString("author", "");
            String a = o.optString("artwork", "");
            p.artwork = a.startsWith("https://") ? a : null;
            return p.feed != null && !p.title.isEmpty() ? p : null;
        }
    }

    private static List<Podcast> itunesResults(JSONObject answer) {
        List<Podcast> out = new ArrayList<>();
        JSONArray list = answer.optJSONArray("results");
        if (list == null) return out;
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r == null) continue;
            Podcast p = new Podcast();
            p.feed = https(r.optString("feedUrl", null));
            p.title = r.optString("collectionName", r.optString("trackName", ""));
            p.author = r.optString("artistName", "");
            String a = r.optString("artworkUrl600", r.optString("artworkUrl100", ""));
            p.artwork = a.startsWith("https://") ? a : null;
            if (p.feed != null && !p.title.isEmpty()) out.add(p);
        }
        return out;
    }

    /** Top podcasts in India right now (Apple's chart), with their feeds. */
    static List<Podcast> topPodcasts() throws Exception {
        return cached("apple:top:in", () -> {
            JSONObject chart = new JSONObject(text("https://rss.marketingtools.apple.com/api/v2/in/podcasts/top/25/podcasts.json"));
            JSONObject feed = chart.optJSONObject("feed");
            JSONArray results = feed != null ? feed.optJSONArray("results") : null;
            if (results == null || results.length() == 0) return new ArrayList<Podcast>();
            StringBuilder ids = new StringBuilder();
            for (int i = 0; i < results.length(); i++) {
                JSONObject r = results.optJSONObject(i);
                String id = r != null ? r.optString("id", "") : "";
                if (!id.matches("\\d+")) continue;
                if (ids.length() > 0) ids.append(',');
                ids.append(id);
            }
            // The chart has no feed addresses: one lookup fetches them all (kept in chart order).
            List<Podcast> found = itunesResults(new JSONObject(text("https://itunes.apple.com/lookup?entity=podcast&country=IN&id=" + ids)));
            List<Podcast> ordered = new ArrayList<>();
            for (int i = 0; i < results.length(); i++) {
                JSONObject r = results.optJSONObject(i);
                String name = r != null ? r.optString("name", "") : "";
                for (Podcast p : found) {
                    if (p.title.equals(name) && !ordered.contains(p)) {
                        ordered.add(p);
                        break;
                    }
                }
            }
            for (Podcast p : found) if (!ordered.contains(p)) ordered.add(p);
            return ordered;
        });
    }

    static List<Podcast> searchPodcasts(String query) throws Exception {
        String url = "https://itunes.apple.com/search?media=podcast&entity=podcast&country=IN&limit=8&term=" + enc(query);
        return cached(url, () -> itunesResults(new JSONObject(text(url))));
    }

    /* ---------- Podcast episodes (the show's RSS feed) ---------- */

    static final class Episode {

        String key; // short hash of the guid (or the audio address)
        String title;
        String url;
        String artwork;
        long durationMs;
    }

    static final class Feed {

        String title = "";
        String author = "";
        String artwork;
        final List<Episode> episodes = new ArrayList<>();
    }

    /** The newest episodes (feeds list newest first), read as they arrive: big feeds stop early. */
    static Feed feed(String feedUrl, int max) throws Exception {
        String url = https(feedUrl);
        if (url == null) throw new IOException("Not a feed address");
        return cached("rss:" + url, () -> {
            HttpURLConnection c = open(url);
            try (InputStream in = c.getInputStream()) {
                return parseFeed(in, max);
            } finally {
                c.disconnect();
            }
        });
    }

    private static Feed parseFeed(InputStream in, int max) throws Exception {
        XmlPullParser x = Xml.newPullParser();
        x.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false);
        x.setInput(in, null);
        Feed f = new Feed();
        Episode ep = null;
        String guid = null;
        boolean inImage = false;
        for (int ev = x.getEventType(); ev != XmlPullParser.END_DOCUMENT; ev = x.next()) {
            if (ev == XmlPullParser.START_TAG) {
                String n = x.getName();
                if ("item".equals(n) || "entry".equals(n)) {
                    ep = new Episode();
                    guid = null;
                } else if (ep == null) {
                    // The show itself.
                    if ("title".equals(n) && f.title.isEmpty() && !inImage) f.title = clean(x.nextText());
                    else if ("itunes:author".equals(n) && f.author.isEmpty()) f.author = clean(x.nextText());
                    else if ("itunes:image".equals(n) && f.artwork == null) f.artwork = https(x.getAttributeValue(null, "href"));
                    else if ("image".equals(n)) inImage = true;
                    else if ("url".equals(n) && inImage && f.artwork == null) f.artwork = https(clean(x.nextText()));
                } else {
                    if ("title".equals(n)) ep.title = clean(x.nextText());
                    else if ("guid".equals(n)) guid = clean(x.nextText());
                    else if ("enclosure".equals(n) && ep.url == null) {
                        String type = x.getAttributeValue(null, "type");
                        String u = x.getAttributeValue(null, "url");
                        boolean audio = type == null || type.isEmpty() ? u != null && u.toLowerCase(Locale.ROOT).matches(".*\\.(mp3|m4a|aac|ogg|opus)(\\?.*)?$") : type.startsWith("audio/");
                        if (audio) ep.url = https(u);
                    } else if ("itunes:image".equals(n)) ep.artwork = https(x.getAttributeValue(null, "href"));
                    else if ("itunes:duration".equals(n)) ep.durationMs = duration(clean(x.nextText()));
                }
            } else if (ev == XmlPullParser.END_TAG) {
                String n = x.getName();
                if ("image".equals(n)) inImage = false;
                if (("item".equals(n) || "entry".equals(n)) && ep != null) {
                    if (ep.url != null) {
                        if (ep.title == null || ep.title.isEmpty()) ep.title = "Episode";
                        ep.key = hash(guid != null && !guid.isEmpty() ? guid : ep.url);
                        if (ep.artwork == null) ep.artwork = f.artwork;
                        f.episodes.add(ep);
                        if (f.episodes.size() >= max) break;
                    }
                    ep = null;
                }
            }
        }
        return f;
    }

    private static String clean(String s) {
        return s == null ? "" : s.replaceAll("\\s+", " ").trim();
    }

    // "1:02:03", "62:03" or seconds.
    private static long duration(String s) {
        try {
            long total = 0;
            for (String part : s.split(":")) total = total * 60 + (long) Double.parseDouble(part.trim());
            return total * 1000L;
        } catch (Exception e) {
            return 0;
        }
    }
}
