package com.tradingpro.v1;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.FileUtils;
import android.util.Log;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows the bundled web app full screen and adds the file handling a WebView lacks. */
public class MainActivity extends Activity {

    private static final int PICK_FILE = 1;
    private static final int REQUEST_CAMERA = 3; // 2 is AlertSetup's

    private final ExecutorService fileWriter = Executors.newSingleThreadExecutor();
    private final BrokerRequests brokers = new BrokerRequests();
    private DownloadSaver downloads;
    private AppUpdater updater;
    private AlertSetup alerts;
    private WebView webView;
    private ValueCallback<Uri[]> pendingPick;
    private PermissionRequest pendingCamera;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        downloads = new DownloadSaver(getContentResolver());
        updater = new AppUpdater(this);
        alerts = new AlertSetup(this);

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            new AlertDialog.Builder(this)
                    .setMessage(R.string.webview_too_old)
                    .setPositiveButton(android.R.string.ok, null)
                    .setOnDismissListener(dialog -> finish())
                    .show();
            return;
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.TRANSPARENT);
        FrameLayout root = new FrameLayout(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        keepClearOfSystemBars(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());

        Set<String> origins = Set.of(WebApp.ORIGIN);
        WebViewCompat.addWebMessageListener(webView, "AndroidDownloads", origins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> saveDownload(message.getData(), replyProxy));
        WebViewCompat.addWebMessageListener(webView, "AndroidAlerts", origins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> alerts.handle(message.getData(), replyProxy));
        WebViewCompat.addWebMessageListener(webView, "AndroidBrokers", origins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> brokers.send(message.getData(),
                        answer -> runOnUiThread(() -> {
                            if (!isDestroyed()) {
                                replyProxy.postMessage(answer);
                            }
                        })));
        WebViewCompat.addDocumentStartJavaScript(webView, readScript(), origins);

        // Opened from the list of recent apps, an old notification must not count again.
        boolean isOldIntent = savedInstanceState != null
                || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String market = isOldIntent ? null : marketOf(getIntent());
        webView.loadUrl(WebApp.ORIGIN + WebApp.BASE_PATH + "index.html" + (market == null ? "" : "#market=" + market));
    }

    /** The market of the price alert that was tapped. */
    private static String marketOf(Intent intent) {
        String market = intent.getStringExtra(AlertService.EXTRA_MARKET);
        return market != null && market.matches("[a-z0-9-]+") ? market : null;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String market = marketOf(intent);
        if (market != null && webView != null) {
            webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('open-market', {detail: '" + market + "'}))", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        alerts.sendStatus();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == AlertSetup.REQUEST_NOTIFICATIONS) {
            alerts.onNotificationsAnswered(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
        } else if (requestCode == REQUEST_CAMERA && pendingCamera != null) {
            answerCamera(pendingCamera);
            pendingCamera = null;
        }
    }

    /** What Android calls the camera or microphone that the page asks for. Null for anything else. */
    private static String permissionFor(String resource) {
        switch (resource) {
            case PermissionRequest.RESOURCE_VIDEO_CAPTURE: return Manifest.permission.CAMERA;
            case PermissionRequest.RESOURCE_AUDIO_CAPTURE: return Manifest.permission.RECORD_AUDIO;
            default: return null;
        }
    }

    /** Gives the page the camera and microphone as far as the user allowed them. */
    private void answerCamera(PermissionRequest request) {
        List<String> allowed = new ArrayList<>();
        for (String resource : request.getResources()) {
            String permission = permissionFor(resource);
            if (permission != null && checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
                allowed.add(resource);
            }
        }
        if (allowed.isEmpty()) {
            request.deny();
        } else {
            request.grant(allowed.toArray(new String[0]));
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        updater.checkIfDue();
    }

    @Override
    protected void onDestroy() {
        updater.close();
        brokers.close();
        // The page that was sending the file is gone, so the rest will never come.
        fileWriter.execute(downloads::discard);
        fileWriter.shutdown();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private void keepClearOfSystemBars(FrameLayout root) {
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
    }

    private String readScript() {
        try (InputStream in = getResources().openRawResource(R.raw.downloads)) {
            ByteArrayOutputStream script = new ByteArrayOutputStream();
            FileUtils.copy(in, script);
            return new String(script.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void saveDownload(String message, JavaScriptReplyProxy reply) {
        fileWriter.execute(() -> {
            DownloadSaver.Outcome outcome = downloads.handle(message);
            String name = downloads.name();
            runOnUiThread(() -> {
                if (isDestroyed()) {
                    return;
                }
                reply.postMessage(outcome == DownloadSaver.Outcome.FAILED ? "failed" : "ok");
                if (outcome == DownloadSaver.Outcome.SAVED) {
                    Toast.makeText(this, getString(R.string.saved_to_downloads, name), Toast.LENGTH_LONG).show();
                } else if (outcome == DownloadSaver.Outcome.FAILED && !isFinishing()) {
                    // A failed backup must not go unnoticed, so this one has to be dismissed.
                    new AlertDialog.Builder(this)
                            .setMessage(getString(R.string.save_failed, name))
                            .setPositiveButton(android.R.string.ok, null)
                            .show();
                }
            });
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_FILE && pendingPick != null) {
            pendingPick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingPick = null;
        }
    }

    private class AppChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (!Uri.parse(WebApp.ORIGIN).getHost().equals(request.getOrigin().getHost())) {
                request.deny();
                return;
            }
            List<String> missing = new ArrayList<>();
            for (String resource : request.getResources()) {
                String permission = permissionFor(resource);
                if (permission != null && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                    missing.add(permission);
                }
            }
            if (missing.isEmpty()) {
                answerCamera(request);
                return;
            }
            if (pendingCamera != null) {
                pendingCamera.deny();
            }
            pendingCamera = request;
            requestPermissions(missing.toArray(new String[0]), REQUEST_CAMERA);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == pendingCamera) {
                pendingCamera = null;
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingPick != null) {
                pendingPick.onReceiveValue(null);
            }
            pendingPick = callback;

            // Android pickers filter by MIME type. The web app asks for extensions such as
            // ".json", which a picker can't match, so every file has to stay selectable.
            String[] accept = params.getAcceptTypes();
            boolean isMimeType = accept.length == 1 && accept[0].contains("/");
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(isMimeType ? accept[0] : "*/*");
            try {
                startActivityForResult(intent, PICK_FILE);
            } catch (ActivityNotFoundException e) {
                pendingPick = null;
                Toast.makeText(MainActivity.this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
                return false;
            }
            return true;
        }
    }

    private class AppWebViewClient extends WebViewClient {
        private final WebViewAssetLoader assets = WebApp.assets(MainActivity.this);

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return assets.shouldInterceptRequest(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (WebViewAssetLoader.DEFAULT_DOMAIN.equals(url.getHost())) {
                return false;
            }
            if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException e) {
                    Log.w("TradingPro", "No browser to open a link", e);
                }
            }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Without this, Android closes the whole app when the page runs out of memory.
            recreate();
            return true;
        }
    }
}
