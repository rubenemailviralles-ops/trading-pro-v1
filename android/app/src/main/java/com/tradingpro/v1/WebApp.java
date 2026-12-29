package com.tradingpro.v1;

import android.content.Context;

import androidx.webkit.WebViewAssetLoader;

/** Where the web app that is bundled with this one lives. */
final class WebApp {

    // The web app's storage belongs to this address. Changing the scheme or host
    // would make every saved trade disappear from the app.
    static final String ORIGIN = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN;
    // Matches "base" in vite.config.ts.
    static final String BASE_PATH = "/trading-pro-v1/";

    static WebViewAssetLoader assets(Context context) {
        return new WebViewAssetLoader.Builder()
                .addPathHandler(BASE_PATH, new WebViewAssetLoader.AssetsPathHandler(context))
                .build();
    }

    private WebApp() {
    }
}
