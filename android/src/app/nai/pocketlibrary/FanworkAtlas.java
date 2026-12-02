package app.nai.pocketlibrary;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.SystemClock;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PushbackInputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Pattern;

/** Provides the WebView with compressed atlas files without copying them through the JS bridge. */
final class FanworkAtlas {
    static final String MANIFEST_ROUTE = "/api/fanwork-atlas/manifest";
    static final String PACK_ROUTE = "/api/fanwork-atlas/pack";
    static final String IMPORT_ROUTE = "/api/fanwork-atlas/import/";

    private static final String RAW = "https://raw.githubusercontent.com/oju706/fanwork-atlas/main/";
    private static final String CDN = "https://cdn.jsdelivr.net/gh/oju706/fanwork-atlas@main/";
    private static final int MANIFEST_LIMIT = 64 * 1024;
    private static final int PACK_LIMIT = 40 * 1024 * 1024;
    private static final int PACK_TIMEOUT_MS = 120_000;
    private static final Pattern PACK_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,99}\\.json\\.gz");

    private final ContentResolver resolver;
    private final File cache;
    private Uri chosenFile;
    private String chosenPath;
    private long chosenUntil;

    FanworkAtlas(ContentResolver resolver, File cache) {
        this.resolver = resolver;
        this.cache = cache;
    }

    private static boolean validPackName(String name) {
        return name != null && PACK_NAME.matcher(name).matches() && !name.contains("..");
    }

    InputStream manifest() throws IOException {
        for (String address : new String[] { RAW + "manifest.json?t=" + System.currentTimeMillis(), CDN + "manifest.json" }) {
            try {
                HttpURLConnection connection = connect(address, MANIFEST_LIMIT, 8000);
                try (InputStream input = connection.getInputStream()) {
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    copyBounded(input, output, MANIFEST_LIMIT, 8000);
                    byte[] contents = output.toByteArray();
                    JSONObject manifest = new JSONObject(new String(contents, StandardCharsets.UTF_8));
                    if (manifest.optString("version").trim().isEmpty() || !validPackName(manifest.optString("packFile"))) {
                        throw new IOException("无效的图鉴清单。");
                    }
                    return new ByteArrayInputStream(contents);
                } finally {
                    connection.disconnect();
                }
            } catch (IOException | JSONException ignored) {
                // Try the other published mirror.
            }
        }
        throw new IOException("暂时无法读取同人图鉴清单，请检查网络后重试。");
    }

    InputStream pack(String name) throws IOException {
        if (!validPackName(name)) throw new IOException("图鉴文件名无效。");
        for (String base : new String[] { CDN, RAW }) {
            File file = File.createTempFile("fanwork-atlas-", ".gz", cache);
            try {
                HttpURLConnection connection = connect(base + name, PACK_LIMIT, PACK_TIMEOUT_MS);
                try (InputStream input = expectGzip(connection.getInputStream());
                     OutputStream output = new FileOutputStream(file)) {
                    long received = copyBounded(input, output, PACK_LIMIT, PACK_TIMEOUT_MS);
                    long expected = connection.getContentLengthLong();
                    if (expected >= 0 && expected != received) throw new IOException("图鉴下载内容不完整。");
                } finally {
                    connection.disconnect();
                }
                // Android can unlink a cache file while the WebView reads the open descriptor.
                InputStream stream = new FileInputStream(file);
                if (file.delete()) return stream;
                return new FilterInputStream(stream) {
                    @Override public void close() throws IOException {
                        try { super.close(); }
                        finally { file.delete(); }
                    }
                };
            } catch (IOException ignored) {
                file.delete();
            }
        }
        throw new IOException("暂时无法下载同人图鉴，请检查网络后重试。");
    }

    synchronized JSONObject selectLocal(Uri uri) throws JSONException {
        String path = IMPORT_ROUTE + UUID.randomUUID();
        JSONObject descriptor = new JSONObject().put("url", path);
        chosenFile = uri;
        chosenPath = path;
        chosenUntil = SystemClock.elapsedRealtime() + 60_000;
        return descriptor;
    }

    InputStream openLocal(String path) throws IOException {
        final Uri uri;
        synchronized (this) {
            if (!path.equals(chosenPath)) return null;
            uri = SystemClock.elapsedRealtime() <= chosenUntil ? chosenFile : null;
            chosenPath = null;
            chosenFile = null;
        }
        if (uri == null) return null;
        InputStream input = resolver.openInputStream(uri);
        if (input == null) throw new IOException("无法读取所选图鉴文件。");
        return expectGzip(new FilterInputStream(input) {
            private int remaining = PACK_LIMIT;

            @Override public int read() throws IOException {
                int value = super.read();
                if (value != -1) consume(1);
                return value;
            }

            @Override public int read(byte[] bytes, int offset, int length) throws IOException {
                int amount = super.read(bytes, offset, Math.min(length, remaining + 1));
                if (amount > 0) consume(amount);
                return amount;
            }

            private void consume(int amount) throws IOException {
                remaining -= amount;
                if (remaining < 0) throw new IOException("图鉴压缩包超过 40 MiB。");
            }
        });
    }

    private static HttpURLConnection connect(String address, int limit, int timeout) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(Math.min(timeout, 15_000));
        connection.setReadTimeout(Math.min(timeout, 20_000));
        connection.setRequestProperty("Accept-Encoding", "identity");
        connection.setRequestProperty("User-Agent", "NAI-Pocket-Library-Android");
        try {
            int status = connection.getResponseCode();
            String encoding = connection.getContentEncoding();
            if (status != HttpURLConnection.HTTP_OK || connection.getContentLengthLong() > limit
                    || (encoding != null && !"identity".equalsIgnoreCase(encoding))) {
                throw new IOException("图鉴来源响应无效。");
            }
            return connection;
        } catch (IOException failure) {
            connection.disconnect();
            throw failure;
        }
    }

    private static InputStream expectGzip(InputStream source) throws IOException {
        PushbackInputStream stream = new PushbackInputStream(source, 2);
        try {
            if (stream.read() != 0x1f || stream.read() != 0x8b) {
                throw new IOException("请选择同人图鉴 .json.gz 文件。");
            }
            stream.unread(new byte[] { (byte) 0x1f, (byte) 0x8b });
            return stream;
        } catch (IOException failure) {
            try { stream.close(); } catch (IOException ignored) {}
            throw failure;
        }
    }

    private static long copyBounded(InputStream input, OutputStream output, int limit, int timeout) throws IOException {
        byte[] buffer = new byte[32 * 1024];
        int total = 0;
        long deadline = SystemClock.elapsedRealtime() + timeout;
        for (int count; (count = input.read(buffer)) != -1;) {
            if (SystemClock.elapsedRealtime() > deadline || count > limit - total) {
                throw new IOException("图鉴读取超时或文件过大。");
            }
            output.write(buffer, 0, count);
            total += count;
        }
        return total;
    }
}
