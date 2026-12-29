package com.tradingpro.v1;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.text.format.DateFormat;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.VisibleForTesting;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Date;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

/**
 * Watches prices while there are alerts, also when the app is closed. The checking itself is the
 * web app's own code, in a page without a screen (alerts.html), so that an alert sees the same lines
 * and signals as the chart. This keeps that page running and shows what it finds.
 */
public class AlertService extends Service {

    static final String EXTRA_MARKET = "market";
    static final String ALERTS_CHANNEL = "price_alerts";
    private static final String WATCHING_CHANNEL = "watching";
    private static final int WATCHING_ID = 1;
    private static final int ALERT_ID = 2;

    private static final long CHECK_MS = TimeUnit.SECONDS.toMillis(10);
    // Nothing is missed by looking less often, as every check covers all prices since the last one.
    private static final long CHECK_ASLEEP_MS = TimeUnit.SECONDS.toMillis(30);
    private static final long RECHECK_MS = TimeUnit.SECONDS.toMillis(3);
    private static final long STUCK_MS = TimeUnit.MINUTES.toMillis(5);
    private static final long PROBLEM_SHOWN_AFTER_MS = TimeUnit.MINUTES.toMillis(5);

    /** Answers the page's requests instead of the internet. */
    @VisibleForTesting
    static volatile Function<Uri, WebResourceResponse> fakeInternet;

    // Only used on the main thread, as are all fields below.
    private static AlertService running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable check = this::check;
    private final Runnable restartPage = this::openPage;
    private PowerManager power;
    private PowerManager.WakeLock wakeLock;
    private WebView page;
    private boolean pageIsReady;
    private boolean foundNothingToWatch;
    private int watching;
    private long problemSince;
    private String shownText;

    /** Starts watching, or looks at once if that is already going on. Call it on the main thread. */
    static void watch(Context context) {
        settings(context).edit().putBoolean("watching", true).apply();
        if (running != null) {
            running.foundNothingToWatch = false;
            running.check();
            return;
        }
        resume(context);
    }

    /** Continues after a restart of the phone or an update of the app. */
    static void resume(Context context) {
        if (!settings(context).getBoolean("watching", false)) {
            return;
        }
        try {
            ContextCompat.startForegroundService(context, new Intent(context, AlertService.class));
        } catch (IllegalStateException e) {
            // Android refuses this at some moments in the background. Opening the app starts it again.
            Log.w("TradingPro", "Could not start watching prices", e);
        }
    }

    static void stop(Context context) {
        settings(context).edit().putBoolean("watching", false).apply();
        if (running != null) {
            running.stopSelf();
        }
    }

    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel alerts = new NotificationChannel(ALERTS_CHANNEL,
                context.getString(R.string.alerts_channel), NotificationManager.IMPORTANCE_HIGH);
        alerts.enableVibration(true);
        manager.createNotificationChannel(alerts);
        NotificationChannel watching = new NotificationChannel(WATCHING_CHANNEL,
                context.getString(R.string.watching_channel), NotificationManager.IMPORTANCE_LOW);
        watching.setShowBadge(false);
        manager.createNotificationChannel(watching);
    }

    private static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("alerts", MODE_PRIVATE);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels(this);
        try {
            ServiceCompat.startForeground(this, WATCHING_ID, watchingNotification(getString(R.string.watching)),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } catch (IllegalStateException e) {
            Log.w("TradingPro", "Android did not let the app watch prices now", e);
            stopSelf();
            return;
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            stopSelf();
            return;
        }
        running = this;
        power = getSystemService(PowerManager.class);
        holdAwake();
        openPage();
    }

    /** Without this the phone's processor sleeps with the screen, and nothing would be checked. */
    @SuppressLint("WakelockTimeout") // released with the last alert
    private void holdAwake() {
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TradingPro:alerts");
        wakeLock.acquire();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!settings(this).getBoolean("watching", false)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (running == this) {
            running = null;
        }
        handler.removeCallbacksAndMessages(null);
        closePage();
        if (wakeLock != null) {
            wakeLock.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @SuppressLint("SetJavaScriptEnabled") // only the app's own page
    private void openPage() {
        closePage();
        page = new WebView(this);
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setAllowFileAccess(false);
        page.getSettings().setAllowContentAccess(false);
        // Android may otherwise end a page that is not on screen first.
        page.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        page.setWebViewClient(new PageClient());
        WebViewCompat.addWebMessageListener(page, "AndroidWatcher", Set.of(WebApp.ORIGIN),
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (view == page) {
                        onMessage(message.getData());
                    }
                });
        page.loadUrl(WebApp.ORIGIN + WebApp.BASE_PATH + "alerts.html");
        handler.postDelayed(restartPage, STUCK_MS);
    }

    private void closePage() {
        handler.removeCallbacks(check);
        handler.removeCallbacks(restartPage);
        pageIsReady = false;
        if (page != null) {
            page.destroy();
            page = null;
        }
    }

    private void check() {
        handler.removeCallbacks(check);
        if (pageIsReady) {
            // The page's own clocks run slowly while it has no screen, so each check is asked for here.
            page.evaluateJavascript("checkAlerts()", null);
        }
    }

    private void onMessage(String text) {
        try {
            JSONObject message = new JSONObject(text);
            switch (message.getString("step")) {
                case "ready":
                    pageIsReady = true;
                    check();
                    break;
                case "alert":
                    showAlert(message);
                    break;
                case "checked":
                    onChecked(message.getInt("watching"), message.isNull("problem") ? null : message.getString("problem"));
                    break;
                default:
                    Log.w("TradingPro", "Unknown message from the alerts page: " + text);
            }
        } catch (JSONException e) {
            Log.e("TradingPro", "Could not read a message from the alerts page", e);
        }
    }

    /** `count` is below zero when the page could not tell. */
    private void onChecked(int count, String problem) {
        handler.removeCallbacks(restartPage);
        handler.postDelayed(restartPage, STUCK_MS);
        handler.removeCallbacks(check);
        if (count == 0) {
            if (foundNothingToWatch) {
                stop(this);
                return;
            }
            // An alert may have been added a moment ago, so this is looked at twice.
            foundNothingToWatch = true;
            handler.postDelayed(check, RECHECK_MS);
            return;
        }
        foundNothingToWatch = false;
        if (count > 0) {
            watching = count;
        }
        long now = System.currentTimeMillis();
        if (problem == null) {
            problemSince = 0;
        } else if (problemSince == 0) {
            problemSince = now;
        }
        String status = watching == 0 ? getString(R.string.watching)
                : getResources().getQuantityString(R.plurals.watching_count, watching, watching);
        if (problemSince != 0 && now - problemSince >= PROBLEM_SHOWN_AFTER_MS) {
            status = getString(R.string.watching_problem, DateFormat.getTimeFormat(this).format(new Date(problemSince)));
        }
        if (!status.equals(shownText)) {
            getSystemService(NotificationManager.class).notify(WATCHING_ID, watchingNotification(status));
        }
        handler.postDelayed(check, power.isInteractive() ? CHECK_MS : CHECK_ASLEEP_MS);
    }

    private Notification watchingNotification(String text) {
        shownText = text;
        return new NotificationCompat.Builder(this, WATCHING_CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(text)
                .setContentIntent(openApp(0, null))
                .setOngoing(true)
                .setShowWhen(false)
                .setSilent(true)
                .build();
    }

    private void showAlert(JSONObject message) throws JSONException {
        String id = message.getString("id");
        String text = message.getString("text");
        getSystemService(NotificationManager.class).notify(id, ALERT_ID, new NotificationCompat.Builder(this, ALERTS_CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(message.getString("title"))
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(openApp(id.hashCode(), message.getString("marketId")))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .build());
    }

    private PendingIntent openApp(int requestCode, String market) {
        Intent open = new Intent(this, MainActivity.class).putExtra(EXTRA_MARKET, market);
        return PendingIntent.getActivity(this, requestCode, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private class PageClient extends WebViewClient {
        private final WebViewAssetLoader assets = WebApp.assets(AlertService.this);

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            WebResourceResponse own = assets.shouldInterceptRequest(request.getUrl());
            Function<Uri, WebResourceResponse> fake = fakeInternet;
            return own == null && fake != null ? fake.apply(request.getUrl()) : own;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == page) {
                closePage();
                handler.postDelayed(restartPage, RECHECK_MS);
            }
            return true;
        }
    }
}
