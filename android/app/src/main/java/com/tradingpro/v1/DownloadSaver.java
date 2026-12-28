package com.tradingpro.v1;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;

/** Writes a file that downloads.js handed over into the phone's Downloads folder. */
final class DownloadSaver {

    static final class Result {
        final String name;
        final boolean saved;

        Result(String name, boolean saved) {
            this.name = name;
            this.saved = saved;
        }
    }

    private DownloadSaver() {}

    static Result save(Context context, String message) {
        String name = "download";
        ContentResolver resolver = context.getContentResolver();
        Uri file = null;
        try {
            JSONObject json = new JSONObject(message);
            name = json.getString("name").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
            if (json.optBoolean("failed")) {
                return new Result(name, false);
            }
            byte[] bytes = Base64.decode(json.getString("data"), Base64.DEFAULT);

            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            String type = json.optString("type");
            values.put(MediaStore.Downloads.MIME_TYPE, type.isEmpty() ? "application/octet-stream" : type);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            // Hidden from other apps until it is complete.
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            file = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (file == null) {
                throw new IOException("MediaStore refused the file");
            }
            try (OutputStream out = resolver.openOutputStream(file)) {
                if (out == null) {
                    throw new IOException("MediaStore gave no output stream");
                }
                out.write(bytes);
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(file, values, null, null);
            return new Result(name, true);
        } catch (IOException | JSONException | RuntimeException e) {
            Log.e("TradingPro", "Saving " + name + " failed", e);
            if (file != null) {
                try {
                    resolver.delete(file, null, null);
                } catch (RuntimeException ignored) {
                    // The system clears unfinished files by itself after a week.
                }
            }
            return new Result(name, false);
        }
    }
}
