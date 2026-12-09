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
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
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
    private static final Pattern SHARD_NAME = Pattern.compile(
            "(?:v[0-9]+(?:\\.[0-9]+){1,2}/)?shards/(?:meta|chars_[0-9]+|outfits_[0-9]+)\\.json\\.gz");
    private static final Pattern SHA256 = Pattern.compile("[a-f0-9]{64}");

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

    private static boolean validShardName(String name) {
        return name != null && SHARD_NAME.matcher(name).matches();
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
                    if (manifest.optString("version").trim().isEmpty()) {
                        throw new IOException("无效的图鉴清单。");
                    }
                    if ("sharded-v1".equals(manifest.optString("format"))) {
                        JSONObject meta = manifest.optJSONObject("meta");
                        String name = meta == null ? "" : meta.optString("file");
                        if (!validShardName(name) || !name.endsWith("/meta.json.gz")) {
                            throw new IOException("无效的图鉴分片清单。");
                        }
                    } else if (!validPackName(manifest.optString("packFile"))) {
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

    InputStream pack(String name, String size, String sha256) throws IOException {
        boolean shard = validShardName(name);
        int limit = PACK_LIMIT;
        byte[] expectedHash = null;
        if (shard) {
            try {
                limit = Integer.parseInt(size);
            } catch (NumberFormatException failure) {
                throw new IOException("图鉴分片大小无效。", failure);
            }
            if (limit < 1 || limit > PACK_LIMIT || sha256 == null || !SHA256.matcher(sha256).matches()) {
                throw new IOException("图鉴分片校验信息无效。");
            }
            expectedHash = new byte[32];
            for (int index = 0; index < expectedHash.length; index++) {
                expectedHash[index] = (byte) Integer.parseInt(sha256.substring(index * 2, index * 2 + 2), 16);
            }
        } else if (!validPackName(name)) {
            throw new IOException("图鉴文件名无效。");
        }
        String suffix = shard ? "?sha256=" + sha256 : "";
        String[] sources = shard ? new String[] { RAW, CDN } : new String[] { CDN, RAW };
        for (String base : sources) {
            File file = File.createTempFile("fanwork-atlas-", ".gz", cache);
            try {
                MessageDigest digest = shard ? newSha256() : null;
                // The repository can replace a shard without changing its filename.
                HttpURLConnection connection = connect(base + name + suffix, limit, PACK_TIMEOUT_MS);
                try (InputStream input = expectGzip(connection.getInputStream());
                     OutputStream output = new FileOutputStream(file)) {
                    OutputStream target = digest == null ? output : new DigestOutputStream(output, digest);
                    long received = copyBounded(input, target, limit, PACK_TIMEOUT_MS);
                    long expected = connection.getContentLengthLong();
                    if (expected >= 0 && expected != received) throw new IOException("图鉴下载内容不完整。");
                    if (shard && (received != limit || !MessageDigest.isEqual(expectedHash, digest.digest()))) {
                        throw new IOException("图鉴分片与发布清单不符。");
                    }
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

    private static MessageDigest newSha256() throws IOException {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException failure) {
            throw new IOException("设备无法校验图鉴分片。", failure);
        }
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
