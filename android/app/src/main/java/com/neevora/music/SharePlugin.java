package com.neevora.music;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Pictures made in Neevora (lyrics cards, your music recap):
 *  - shareImage: Android's share sheet (WhatsApp, Instagram, …) with the picture
 *  - saveImage:  saved to the phone's Pictures/Neevora folder (shows in the gallery)
 * The picture arrives from the page as a base64 PNG.
 */
@CapacitorPlugin(name = "NeevoraShare")
public class SharePlugin extends Plugin {

    private static byte[] decode(String data) {
        String b64 = data.contains(",") ? data.substring(data.indexOf(',') + 1) : data;
        return Base64.decode(b64, Base64.DEFAULT);
    }

    private static String safeName(String name) {
        String n = (name == null || name.isEmpty() ? "neevora" : name).replaceAll("[^A-Za-z0-9 _-]", "").trim();
        if (n.isEmpty()) n = "neevora";
        return n.length() > 60 ? n.substring(0, 60) : n;
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("No picture");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), "shared");
            dir.mkdirs();
            // Old shared pictures aren't needed any more.
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 3600_000L) f.delete();
            File file = new File(dir, safeName(call.getString("name")) + ".png");
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(decode(data));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            String text = call.getString("text");
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, call.getString("title", "Share"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't share the picture");
        }
    }

    @PluginMethod
    public void saveImage(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("No picture");
            return;
        }
        String name = safeName(call.getString("name")) + "-" + System.currentTimeMillis() + ".png";
        try {
            byte[] bytes = decode(data);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // Android 10+: no storage permission needed for the app's own pictures.
                ContentValues v = new ContentValues();
                v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                v.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Neevora");
                Uri uri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("no uri");
                try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new Exception("no stream");
                    out.write(bytes);
                }
            } else {
                File dir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Neevora");
                dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(new File(dir, name))) {
                    out.write(bytes);
                }
            }
            JSObject r = new JSObject();
            r.put("saved", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Couldn't save the picture");
        }
    }
}
