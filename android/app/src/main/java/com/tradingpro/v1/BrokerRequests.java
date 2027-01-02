package com.tradingpro.v1;

import android.net.Uri;
import android.os.FileUtils;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Sends the web app's requests to brokers. Some brokers do not answer web pages, which a WebView
 * counts as, but they do answer apps. Keep the hosts the same as in src/brokers.
 */
final class BrokerRequests {

    private static final Set<String> HOSTS = Set.of(
            "fapi.binance.com", "demo-fapi.binance.com", "api.binance.com",
            "openapi.okx.com", "eea.okx.com", "us.okx.com",
            "api.bybit.com", "api-demo.bybit.com", "api.bybit.eu", "api.bybit.ae", "api.bybit.tr",
            "api.bybit.kz", "api.bybit.id",
            "api.gateio.ws", "api-testnet.gateapi.io",
            "api-fxtrade.oanda.com", "api-fxpractice.oanda.com",
            // Only imported from
            "api.bitget.com", "api-futures.kucoin.com", "api.mexc.com", "openapi.blofin.com", "futures.kraken.com",
            "api.hyperliquid.xyz", "indexer.dydx.trade", "ndcdyn.interactivebrokers.com", "api.alpaca.markets",
            "paper-api.alpaca.markets", "api.tradier.com", "api.tastyworks.com", "live.trading212.com",
            "demo.trading212.com", "api.topstepx.com");
    private static final int TIMEOUT_MS = 20_000;

    private final ExecutorService network = Executors.newFixedThreadPool(6);

    /** Answers on a background thread. Status 0 means that the broker gave no answer. */
    void send(String message, Consumer<String> reply) {
        network.execute(() -> {
            String id = "";
            int status = 0;
            String text = "";
            try {
                JSONObject request = new JSONObject(message);
                id = request.getString("id");
                HttpURLConnection connection = open(request);
                try {
                    status = connection.getResponseCode();
                    text = read(status >= 400 ? connection.getErrorStream() : connection.getInputStream());
                } finally {
                    connection.disconnect();
                }
            } catch (IOException | JSONException | IllegalArgumentException e) {
                // The address is left out, because it can hold a signature
                Log.w("TradingPro", "A broker request failed: " + e.getClass().getSimpleName());
                status = 0;
            }
            try {
                reply.accept(new JSONObject().put("id", id).put("status", status).put("text", text).toString());
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    void close() {
        network.shutdown();
    }

    private static HttpURLConnection open(JSONObject request) throws IOException, JSONException {
        String address = request.getString("url");
        Uri uri = Uri.parse(address);
        if (!"https".equals(uri.getScheme()) || !HOSTS.contains(uri.getHost()) || !HOSTS.contains(new URL(address).getHost())) {
            throw new IllegalArgumentException("Not a broker");
        }
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        // A key must never follow a redirect to another address
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestMethod(request.getString("method"));
        JSONObject headers = request.getJSONObject("headers");
        for (Iterator<String> names = headers.keys(); names.hasNext(); ) {
            String name = names.next();
            connection.setRequestProperty(name, headers.getString(name));
        }
        if (!"GET".equals(request.getString("method")) && !"DELETE".equals(request.getString("method"))) {
            byte[] body = request.optString("body").getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);
            // Without a fixed length, also of nothing, Android may quietly send an order again when
            // the connection drops
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
        }
        return connection;
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) {
            return "";
        }
        try (InputStream input = in) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            FileUtils.copy(input, bytes);
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
