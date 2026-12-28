package com.tradingpro.v1;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.widget.ProgressBar;

import androidx.core.content.ContextCompat;
import androidx.core.content.IntentCompat;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Offers newer releases from GitHub and installs them over this one, which keeps
 * the app's data. Android itself refuses an APK signed with a different key.
 */
final class AppUpdater {

    // The tag that android.yml gives each release. Its last number is the versionCode.
    private static final Pattern RELEASE = Pattern.compile("/releases/tag/(android-v\\d+\\.\\d+\\.(\\d+))$");
    private static final long CHECK_INTERVAL_MS = TimeUnit.HOURS.toMillis(12);
    private static final int TIMEOUT_MS = 20_000;

    private final Activity activity;
    private final String installStatusAction;
    private final ExecutorService background = Executors.newSingleThreadExecutor();
    private long lastCheck;
    private boolean busy;
    private AlertDialog dialog;

    private final BroadcastReceiver installStatus = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            onInstallStatus(intent);
        }
    };

    AppUpdater(Activity activity) {
        this.activity = activity;
        installStatusAction = activity.getPackageName() + ".INSTALL_STATUS";
        ContextCompat.registerReceiver(activity, installStatus, new IntentFilter(installStatusAction),
                ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    void close() {
        activity.unregisterReceiver(installStatus);
        background.shutdownNow();
        dismissDialog();
    }

    /** Looks for a newer release, unless that happened recently. Stays silent when offline. */
    void checkIfDue() {
        long now = SystemClock.elapsedRealtime();
        if (busy || (lastCheck != 0 && now - lastCheck < CHECK_INTERVAL_MS)) {
            return;
        }
        lastCheck = now;
        background.execute(() -> {
            try {
                Matcher release = RELEASE.matcher(latestReleaseUrl());
                if (release.find() && Long.parseLong(release.group(2)) > BuildConfig.VERSION_CODE) {
                    String tag = release.group(1);
                    onScreen(() -> offer(tag));
                }
            } catch (IOException | RuntimeException e) {
                Log.i("TradingPro", "Could not check for an update", e);
            }
        });
    }

    /** GitHub answers this address with a redirect to the newest release. */
    private String latestReleaseUrl() throws IOException {
        HttpURLConnection connection = open(BuildConfig.RELEASES_URL + "/latest");
        try {
            connection.setInstanceFollowRedirects(false);
            String location = connection.getHeaderField("Location");
            return location == null ? "" : location;
        } finally {
            connection.disconnect();
        }
    }

    private void offer(String tag) {
        show(new AlertDialog.Builder(activity)
                .setTitle(R.string.update_title)
                .setMessage(R.string.update_message)
                .setPositiveButton(R.string.update_now, (d, which) -> download(tag))
                .setNegativeButton(R.string.update_later, null));
    }

    private void download(String tag) {
        busy = true;
        ProgressBar progress = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        int margin = Math.round(24 * activity.getResources().getDisplayMetrics().density);
        progress.setPadding(margin, margin, margin, margin);
        progress.setIndeterminate(true);
        show(new AlertDialog.Builder(activity)
                .setTitle(R.string.update_downloading)
                .setView(progress)
                .setCancelable(false));

        background.execute(() -> {
            PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
            int sessionId = -1;
            try {
                // Leftovers of updates that were never finished.
                for (PackageInstaller.SessionInfo old : installer.getMySessions()) {
                    installer.abandonSession(old.getSessionId());
                }
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                sessionId = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(sessionId)) {
                    copyApk(BuildConfig.RELEASES_URL + "/download/" + tag + "/trading-pro.apk", session, progress);
                    // The system adds the outcome to this intent, so it has to be mutable.
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT
                            | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    Intent status = new Intent(installStatusAction).setPackage(activity.getPackageName());
                    session.commit(PendingIntent.getBroadcast(activity, 0, status, flags).getIntentSender());
                }
            } catch (IOException | RuntimeException e) {
                Log.e("TradingPro", "Downloading the update failed", e);
                if (sessionId != -1) {
                    try {
                        installer.abandonSession(sessionId);
                    } catch (RuntimeException ignored) {
                        // Already gone.
                    }
                }
                onScreen(() -> fail(R.string.update_download_failed));
            }
        });
    }

    private void copyApk(String url, PackageInstaller.Session session, ProgressBar progress) throws IOException {
        HttpURLConnection connection = open(url);
        try {
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("HTTP " + connection.getResponseCode() + " for " + url);
            }
            long size = connection.getContentLengthLong();
            try (InputStream in = connection.getInputStream();
                 OutputStream out = session.openWrite("trading-pro.apk", 0, size)) {
                byte[] buffer = new byte[64 * 1024];
                long done = 0;
                for (int read; (read = in.read(buffer)) != -1; ) {
                    out.write(buffer, 0, read);
                    done += read;
                    if (size > 0) {
                        int percent = (int) (done * 100 / size);
                        onScreen(() -> {
                            progress.setIndeterminate(false);
                            progress.setProgress(percent);
                        });
                    }
                }
                if (size > 0 && done != size) {
                    throw new IOException("Got " + done + " of " + size + " bytes");
                }
                session.fsync(out);
            }
        } finally {
            connection.disconnect();
        }
    }

    private void onInstallStatus(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            dismissDialog();
            Intent confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent.class);
            if (confirm != null) {
                // Android's own install screen. It also explains how to allow installs the first time.
                activity.startActivity(confirm);
            }
            busy = false;
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            dismissDialog();
            busy = false;
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.e("TradingPro", "Installing the update failed: "
                    + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            fail(R.string.update_install_failed);
        }
    }

    private void fail(int message) {
        busy = false;
        show(new AlertDialog.Builder(activity)
                .setMessage(message)
                .setPositiveButton(android.R.string.ok, null));
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        return connection;
    }

    private void onScreen(Runnable action) {
        activity.runOnUiThread(() -> {
            if (!activity.isFinishing() && !activity.isDestroyed()) {
                action.run();
            }
        });
    }

    private void show(AlertDialog.Builder builder) {
        dismissDialog();
        dialog = builder.show();
    }

    private void dismissDialog() {
        if (dialog != null) {
            dialog.dismiss();
            dialog = null;
        }
    }
}
