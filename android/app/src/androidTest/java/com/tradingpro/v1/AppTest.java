package com.tradingpro.v1;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.Manifest;
import android.app.Activity;
import android.app.Instrumentation;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.service.notification.StatusBarNotification;
import android.view.ViewGroup;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.Configurator;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.Scanner;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Drives the real web app inside the real Android app, with real taps. */
@RunWith(AndroidJUnit4.class)
public class AppTest {

    private static final long TIMEOUT_MS = 60_000;
    private static final Uri DOWNLOADS = MediaStore.Downloads.EXTERNAL_CONTENT_URI;

    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final Context context = instrumentation.getTargetContext();
    private final ContentResolver resolver = context.getContentResolver();
    private final UiDevice device = UiDevice.getInstance(instrumentation);
    private ActivityScenario<MainActivity> app;

    @Before
    public void open() throws Exception {
        // The web app has endless animations, so the screen never counts as idle and
        // every lookup would wait out the full 10 seconds.
        Configurator.getInstance().setWaitForIdleTimeout(0);
        resolver.delete(DOWNLOADS, null, null);
        app = ActivityScenario.launch(MainActivity.class);
        waitForPage();
    }

    @After
    public void close() {
        resolver.delete(DOWNLOADS, null, null);
        app.close();
    }

    /** Backups carry screenshots, so they can be far larger than one message to the app. */
    @Test
    public void largeFilesAreSavedWhole() throws Exception {
        js("(() => { const part = '0123456789abcdef'.repeat(65536);"
                + "const link = document.createElement('a');"
                + "link.href = URL.createObjectURL(new Blob([...Array(40).fill(part), 'end']));"
                + "link.download = 'large.txt'; link.click(); URL.revokeObjectURL(link.href); })()");
        try (DataInputStream data = new DataInputStream(new BufferedInputStream(
                resolver.openInputStream(waitForDownload("large%")), 1 << 20))) {
            byte[] buffer = new byte[16];
            byte[] expected = "0123456789abcdef".getBytes(StandardCharsets.UTF_8);
            for (int i = 0; i < 40 * 65536; i++) {
                data.readFully(buffer);
                if (!Arrays.equals(expected, buffer)) {
                    fail("Wrong content in block " + i);
                }
            }
            assertEquals('e', data.read());
            assertEquals('n', data.read());
            assertEquals('d', data.read());
            assertEquals(-1, data.read());
        }
    }

    @Test
    public void brokerRequestsOnlyGoToBrokers() throws Exception {
        js("(() => { AndroidBrokers.onmessage = e => { window.brokerAnswer = e.data; };"
                + " AndroidBrokers.postMessage(JSON.stringify({ id: 'a', method: 'GET',"
                + " url: 'https://example.com/', headers: {} })); })()");
        waitFor("JSON.parse(window.brokerAnswer ?? '{}').id === 'a'");
        assertEquals("0", js("JSON.parse(window.brokerAnswer).status"));
    }

    @Test
    public void backupIsSavedAndRestoredDataSurvivesClosingTheApp() throws Exception {
        // A new user is asked how to begin. Once answered, the welcome would cover Settings below if it came back.
        waitFor("!!document.querySelector('.welcome')");
        tap("Look around first");
        waitFor("!document.querySelector('.welcome')");
        openSettings();
        tap("Backup JSON");
        Uri backupFile = waitForDownload("trading_vault_backup_%.json");
        JSONObject backup = new JSONObject(read(backupFile));
        assertTrue(backup.getJSONArray("systems").length() > 0);

        // Restore an edited copy, so that finding the edit proves the restore ran.
        backup.put("liveTrades", new JSONArray().put(new JSONObject()
                .put("id", "restored-by-test")
                .put("systemId", backup.getJSONArray("systems").getJSONObject(0).getString("id"))
                .put("tradeNumber", 1)
                .put("pair", "EUR/USD")
                .put("direction", "long")
                .put("entryPrice", 1.1)
                .put("stopLoss", 1.09)
                .put("status", "active")
                .put("notes", "")
                .put("date", "2026-01-02")));
        Uri edited = write("edited_backup.json", backup.toString());

        IntentFilter picker = new IntentFilter(Intent.ACTION_GET_CONTENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.addDataType("*/*");
        Instrumentation.ActivityMonitor monitor = instrumentation.addMonitor(picker,
                new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().setData(edited)), true);
        js("window.beforeRestore = true");
        tap("Restore JSON");

        // The app confirms the restore with a dialog and then reloads the page.
        long deadline = SystemClock.uptimeMillis() + TIMEOUT_MS;
        while (!"true".equals(js("window.beforeRestore === undefined"))) {
            if (SystemClock.uptimeMillis() > deadline) {
                fail("The page never reloaded after the restore. File picker opened: " + monitor.getHits()
                        + ". On screen: " + screen());
            }
            acceptDialog();
            SystemClock.sleep(500);
        }
        assertEquals(1, monitor.getHits());
        instrumentation.removeMonitor(monitor);
        waitForPage();

        // Closing the app must not lose the restored data. A second backup shows what the
        // app holds, wherever the web app chooses to store it.
        app.close();
        app = ActivityScenario.launch(MainActivity.class);
        waitForPage();
        resolver.delete(DOWNLOADS, null, null);
        openSettings();
        tap("Backup JSON");
        JSONArray liveTrades = new JSONObject(read(waitForDownload("trading_vault_backup_%.json")))
                .getJSONArray("liveTrades");
        assertEquals(1, liveTrades.length());
        assertEquals("restored-by-test", liveTrades.getJSONObject(0).getString("id"));
    }

    /** The whole point of price alerts: the app is closed, price reaches a line or the target of a trade, and the phone says so. */
    @Test
    public void priceAlertArrivesWhileTheAppIsClosed() throws Exception {
        if (Build.VERSION.SDK_INT >= 33) {
            instrumentation.getUiAutomation().grantRuntimePermission(context.getPackageName(),
                    Manifest.permission.POST_NOTIFICATIONS);
        }
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        AtomicReference<String> price = new AtomicReference<>("100");
        AlertService.fakeInternet = url -> {
            long minute = System.currentTimeMillis() / 60_000 * 60_000;
            String p = price.get();
            String candles = "[[" + minute + ",\"" + p + "\",\"" + p + "\",\"" + p + "\",\"" + p + "\",\"1\"]]";
            return new WebResourceResponse("application/json", "utf-8", 200, "OK",
                    Map.of("Access-Control-Allow-Origin", "*"),
                    new ByteArrayInputStream(candles.getBytes(StandardCharsets.UTF_8)));
        };
        try {
            // While starting, just after its first draw, the app writes its own list of open trades. That would wipe
            // the trade below, so wait for the other thing that it writes in that same step. The page before the reload
            // can still be starting too, so what it wrote only goes as it leaves.
            js("window.beforeReload = true; addEventListener('pagehide', () => localStorage.removeItem('setting_theme')); location.reload()");
            waitFor("window.beforeReload === undefined && localStorage.getItem('setting_theme') !== null");
            waitForPage();
            js("(() => {"
                    + "const line = {id: 'line', kind: 'horizontal-line', points: [{time: 1700000000, price: 105}], style: {color: '#ffffff', width: 1}};"
                    + "localStorage.setItem('saved_charts', JSON.stringify({charts: [{id: 'chart', name: 'Test', marketId: 'eth', drawings: [line], updatedAt: 1}], open: {}}));"
                    + "localStorage.setItem('price_alerts', JSON.stringify([{id: 'alert', kind: 'line', marketId: 'eth', timeframeId: '1h', chartId: 'chart', drawingId: 'line',"
                    + "  price: 100, armedAt: Date.now() - 60000, isOn: true}]));"
                    + "const position = {direction: 'long', entry: 100, stop: 90, initialStop: 90, target: 104, trailR: null, openedAt: 0};"
                    + "localStorage.setItem('open_trades', JSON.stringify([{id: 'trade', key: 'k', marketId: 'eth', position, since: Date.now() / 1000 - 60, isTyped: false}]));"
                    + "window.dispatchEvent(new Event('price-alerts'));"
                    + "})()");
            waitForNotification(notifications, "Watching 2 alerts and trades");
            app.close();
            SystemClock.sleep(15_000); // more than one check without the app
            assertNull(find(notifications, "ETH/USD touched your horizontal line"));
            assertNull(find(notifications, "ETH/USD hit your take profit"));

            price.set("106");
            waitForNotification(notifications, "ETH/USD hit your take profit");
            Notification alert = waitForNotification(notifications, "ETH/USD touched your horizontal line");

            // Nothing is left to watch, so the app stops running in the background.
            long deadline = SystemClock.uptimeMillis() + TIMEOUT_MS;
            while (find(notifications, "Watching") != null) {
                if (SystemClock.uptimeMillis() > deadline) {
                    fail("The app keeps running without alerts");
                }
                SystemClock.sleep(250);
            }

            assertNotNull(alert.contentIntent);
            app = ActivityScenario.launch(new Intent(context, MainActivity.class)
                    .putExtra(AlertService.EXTRA_MARKET, "eth"));
            waitForPage();
            waitFor("document.querySelector('.live-market')?.textContent === 'ETH/USD'");
            js("['saved_charts', 'price_alerts', 'price_alert_progress', 'open_trades', 'open_trade_progress', 'live_chart'].forEach(key => localStorage.removeItem(key))");
        } finally {
            AlertService.fakeInternet = null;
            notifications.cancelAll();
        }
    }

    private Notification waitForNotification(NotificationManager notifications, String title) throws Exception {
        long deadline = SystemClock.uptimeMillis() + TIMEOUT_MS;
        while (SystemClock.uptimeMillis() < deadline) {
            Notification found = find(notifications, title);
            if (found != null) {
                return found;
            }
            SystemClock.sleep(250);
        }
        StringBuilder shown = new StringBuilder();
        for (StatusBarNotification n : notifications.getActiveNotifications()) {
            shown.append(n.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE)).append(" | ");
        }
        throw new AssertionError("No notification \"" + title + "\". Shown: " + shown + ". On screen: " + screen());
    }

    private static Notification find(NotificationManager notifications, String title) {
        for (StatusBarNotification n : notifications.getActiveNotifications()) {
            CharSequence text = n.getNotification().extras.getCharSequence(Notification.EXTRA_TITLE);
            if (text != null && text.toString().startsWith(title)) {
                return n.getNotification();
            }
        }
        return null;
    }

    private void openSettings() throws Exception {
        waitFor("!!document.getElementById('settings-trigger')");
        tapElement("document.getElementById('settings-trigger')");
        waitFor("document.body.innerText.toLowerCase().includes('restore json')");
    }

    private void tap(String text) throws Exception {
        tapElement("[...document.querySelectorAll('span')].find(e => e.textContent.trim() === '" + text + "')");
    }

    /** Sends a real touch, because file pickers only open after one. */
    private void tapElement(String element) throws Exception {
        js(element + ".scrollIntoView({block: 'center', behavior: 'instant'})");
        SystemClock.sleep(1000);
        JSONObject point = new JSONObject(js("(() => { const r = " + element + ".getBoundingClientRect();"
                + "return {x: (r.left + r.width / 2) * devicePixelRatio, y: (r.top + r.height / 2) * devicePixelRatio}; })()"));
        int[] corner = new int[2];
        app.onActivity(activity -> webView(activity).getLocationOnScreen(corner));
        dismissOtherAppsFreezing();
        // On a slow emulator a tap can last so long that it counts as a long press, which selects the
        // text under it instead of clicking. Only then, tap again.
        js("getSelection().removeAllRanges()");
        for (int attempt = 0; attempt < 3; attempt++) {
            assertTrue(device.click(corner[0] + (int) point.getDouble("x"), corner[1] + (int) point.getDouble("y")));
            SystemClock.sleep(500);
            if (!"true".equals(js("getSelection().toString() !== ''"))) {
                return;
            }
            js("getSelection().removeAllRanges()");
        }
        fail("Every tap on " + element + " became a long press");
    }

    /**
     * The emulator's own apps, such as its home screen, can freeze while it starts up. Android's
     * dialog about that covers this app and takes the tap. If this app froze, the dialog stays
     * and the test fails.
     */
    private void dismissOtherAppsFreezing() {
        UiObject2 wait = device.findObject(By.res("android:id/aerr_wait"));
        if (wait != null && !device.hasObject(By.res("android:id/alertTitle")
                .textStartsWith(context.getString(R.string.app_name)))) {
            wait.click();
            SystemClock.sleep(1000);
        }
    }

    private void acceptDialog() {
        UiObject2 ok = device.findObject(By.res("android:id/button1"));
        if (ok != null) {
            ok.click();
        }
    }

    private String screen() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        device.dumpWindowHierarchy(out);
        Matcher text = Pattern.compile(" text=\"([^\"]+)\"").matcher(out.toString(StandardCharsets.UTF_8.name()));
        StringBuilder found = new StringBuilder();
        while (text.find() && found.length() < 1500) {
            found.append(text.group(1)).append(" | ");
        }
        return found.toString();
    }

    private void waitForPage() throws Exception {
        waitFor("document.readyState === 'complete' && document.getElementById('root')?.childElementCount > 0");
    }

    private void waitFor(String condition) throws Exception {
        long deadline = SystemClock.uptimeMillis() + TIMEOUT_MS;
        while (!"true".equals(js(condition))) {
            if (SystemClock.uptimeMillis() > deadline) {
                fail("Timed out waiting for: " + condition + ". On screen: " + screen());
            }
            SystemClock.sleep(250);
        }
    }

    /** Returns the JSON result, or "" while the page is blocked, for example by a dialog. */
    private String js(String script) throws Exception {
        AtomicReference<String> result = new AtomicReference<>("");
        CountDownLatch done = new CountDownLatch(1);
        app.onActivity(activity -> webView(activity).evaluateJavascript(script, value -> {
            result.set(value);
            done.countDown();
        }));
        done.await(5, TimeUnit.SECONDS);
        return result.get();
    }

    private static WebView webView(Activity activity) {
        ViewGroup content = activity.findViewById(android.R.id.content);
        return (WebView) ((ViewGroup) content.getChildAt(0)).getChildAt(0);
    }

    private Uri waitForDownload(String namePattern) {
        long deadline = SystemClock.uptimeMillis() + TIMEOUT_MS;
        while (SystemClock.uptimeMillis() < deadline) {
            try (Cursor cursor = resolver.query(DOWNLOADS, new String[]{MediaStore.Downloads._ID},
                    MediaStore.Downloads.DISPLAY_NAME + " LIKE ? AND " + MediaStore.Downloads.IS_PENDING + " = 0",
                    new String[]{namePattern}, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    return ContentUris.withAppendedId(DOWNLOADS, cursor.getLong(0));
                }
            }
            SystemClock.sleep(250);
        }
        throw new AssertionError("Nothing matching " + namePattern + " reached Downloads");
    }

    private String read(Uri file) throws Exception {
        try (InputStream in = resolver.openInputStream(file);
             Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name()).useDelimiter("\\A")) {
            return scanner.next();
        }
    }

    private Uri write(String name, String text) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
        Uri file = resolver.insert(DOWNLOADS, values);
        assertNotNull(file);
        try (OutputStream out = resolver.openOutputStream(file)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
        return file;
    }
}
