package com.neevora.music;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Downloads: songs whose owners allow it, saved inside Neevora's own storage
 * (files/downloads) so they play without internet. Nothing is put in the
 * phone's shared folders, and everything goes when Neevora is uninstalled.
 */
@CapacitorPlugin(name = "NeevoraDownloads")
public class DownloadsPlugin extends Plugin {

    private final ExecutorService pool = Executors.newFixedThreadPool(2);

    static File dir(android.content.Context c) {
        File d = new File(c.getFilesDir(), "downloads");
        d.mkdirs();
        return d;
    }

    private static String safe(String id) {
        return id == null ? "" : id.replaceAll("[^A-Za-z0-9_.-]", "_");
    }

    @PluginMethod
    public void download(PluginCall call) {
        String id = safe(call.getString("id"));
        String url = call.getString("url");
        if (id.isEmpty() || url == null || !url.startsWith("https://")) {
            call.reject("Bad download");
            return;
        }
        pool.execute(() -> {
            File part = new File(dir(getContext()), id + ".part");
            File done = new File(dir(getContext()), id + ".audio");
            HttpURLConnection con = null;
            try {
                String at = url;
                // Follow redirects (Audius sends you to the nearest server), https only.
                for (int hop = 0; hop < 5; hop++) {
                    con = (HttpURLConnection) new URL(at).openConnection();
                    con.setInstanceFollowRedirects(false);
                    con.setConnectTimeout(15000);
                    con.setReadTimeout(30000);
                    con.setRequestProperty("User-Agent", "Neevora");
                    int code = con.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String next = con.getHeaderField("Location");
                        con.disconnect();
                        if (next == null || !next.startsWith("https://")) throw new Exception("redirect");
                        at = next;
                        continue;
                    }
                    if (code != 200) throw new Exception("http " + code);
                    break;
                }
                long total = con.getContentLengthLong();
                long got = 0;
                long lastSent = 0;
                try (InputStream in = con.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        got += n;
                        DataUsage.add(n);
                        long now = System.currentTimeMillis();
                        if (now - lastSent > 400) {
                            lastSent = now;
                            JSObject p = new JSObject();
                            p.put("id", call.getString("id"));
                            p.put("done", got);
                            p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                if (got < 10_000) throw new Exception("too small");
                if (done.exists()) done.delete();
                if (!part.renameTo(done)) throw new Exception("rename");
                JSObject r = new JSObject();
                r.put("path", "file://" + done.getAbsolutePath());
                r.put("size", got);
                call.resolve(r);
            } catch (Exception e) {
                part.delete();
                call.reject("Couldn't download this song. Check your connection and try again.");
            } finally {
                if (con != null) con.disconnect();
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String id = safe(call.getString("id"));
        new File(dir(getContext()), id + ".audio").delete();
        new File(dir(getContext()), id + ".part").delete();
        call.resolve();
    }
}
