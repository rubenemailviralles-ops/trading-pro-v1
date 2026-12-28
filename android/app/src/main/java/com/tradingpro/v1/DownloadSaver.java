package com.tradingpro.v1;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;

/**
 * Writes the files that downloads.js sends into the phone's Downloads folder.
 * Files arrive one at a time, in pieces. Use from a single thread.
 */
final class DownloadSaver {

    enum Outcome { CONTINUE, SAVED, FAILED }

    private final ContentResolver resolver;
    private String name = "download";
    private Uri file;
    private OutputStream out;

    DownloadSaver(ContentResolver resolver) {
        this.resolver = resolver;
    }

    /** The name of the file handled last. */
    String name() {
        return name;
    }

    Outcome handle(String message) {
        try {
            JSONObject json = new JSONObject(message);
            switch (json.getString("step")) {
                case "start":
                    discard();
                    start(json.getString("name"), json.getString("type"));
                    return Outcome.CONTINUE;
                case "data":
                    if (out == null) {
                        throw new IOException("No file is open");
                    }
                    out.write(Base64.decode(json.getString("data"), Base64.DEFAULT));
                    return Outcome.CONTINUE;
                case "finish":
                    finish();
                    return Outcome.SAVED;
                default:
                    throw new IOException("The page could not read the file");
            }
        } catch (IOException | JSONException | RuntimeException e) {
            Log.e("TradingPro", "Saving " + name + " failed", e);
            discard();
            return Outcome.FAILED;
        }
    }

    private void start(String requestedName, String type) throws IOException {
        name = requestedName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, type.isEmpty() ? "application/octet-stream" : type);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        // Hidden from other apps until it is complete.
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        file = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (file == null) {
            throw new IOException("MediaStore refused the file");
        }
        out = resolver.openOutputStream(file);
        if (out == null) {
            throw new IOException("MediaStore gave no output stream");
        }
    }

    private void finish() throws IOException {
        if (out == null) {
            throw new IOException("No file is open");
        }
        out.close();
        out = null;
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(file, values, null, null);
        file = null;
    }

    /** Removes a file that was started but not finished. */
    void discard() {
        try {
            if (out != null) {
                out.close();
            }
        } catch (IOException e) {
            Log.w("TradingPro", "Closing an unfinished file failed", e);
        }
        out = null;
        if (file != null) {
            try {
                resolver.delete(file, null, null);
            } catch (RuntimeException e) {
                // Android clears unfinished files by itself after a week.
                Log.w("TradingPro", "Removing an unfinished file failed", e);
            }
        }
        file = null;
    }
}
