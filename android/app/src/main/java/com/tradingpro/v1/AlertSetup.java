package com.tradingpro.v1;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;

import androidx.webkit.JavaScriptReplyProxy;

import org.json.JSONException;
import org.json.JSONObject;

/** Lets the web app switch the watching of prices on and off, and ask for what that needs. */
final class AlertSetup {

    static final int REQUEST_NOTIFICATIONS = 2;

    private final Activity activity;
    private JavaScriptReplyProxy reply;
    private boolean couldExplain;

    AlertSetup(Activity activity) {
        this.activity = activity;
    }

    void handle(String message, JavaScriptReplyProxy reply) {
        this.reply = reply;
        try {
            switch (new JSONObject(message).getString("step")) {
                case "watch":
                    AlertService.watch(activity);
                    break;
                case "stop":
                    AlertService.stop(activity);
                    break;
                case "allowNotifications":
                    allowNotifications();
                    break;
                case "allowAwake":
                    allowAwake();
                    break;
                default:
                    sendStatus();
            }
        } catch (JSONException e) {
            Log.e("TradingPro", "Could not read a message about alerts", e);
        }
    }

    /** Tells the page what is allowed now. Also called when the user comes back from a settings screen. */
    void sendStatus() {
        if (reply == null) {
            return;
        }
        AlertService.createChannels(activity);
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(AlertService.ALERTS_CHANNEL);
        try {
            reply.postMessage(new JSONObject()
                    .put("canNotify", manager.areNotificationsEnabled()
                            && channel.getImportance() != NotificationManager.IMPORTANCE_NONE)
                    .put("canStayAwake", activity.getSystemService(PowerManager.class)
                            .isIgnoringBatteryOptimizations(activity.getPackageName()))
                    .toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void allowNotifications() {
        if (Build.VERSION.SDK_INT >= 33
                && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            couldExplain = activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS);
            activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
            return;
        }
        openNotificationSettings();
    }

    void onNotificationsAnswered(boolean isGranted) {
        // After two refusals Android no longer asks, and only its settings can change this.
        if (!isGranted && !couldExplain && Build.VERSION.SDK_INT >= 33
                && !activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            openNotificationSettings();
        }
        sendStatus();
    }

    private void openNotificationSettings() {
        open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName()));
    }

    @SuppressLint("BatteryLife") // alerts the user set have to arrive while the phone sleeps
    private void allowAwake() {
        open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.fromParts("package", activity.getPackageName(), null)));
    }

    private void open(Intent settings) {
        try {
            activity.startActivity(settings);
        } catch (ActivityNotFoundException e) {
            Log.w("TradingPro", "This phone has no such settings screen", e);
        }
    }
}
