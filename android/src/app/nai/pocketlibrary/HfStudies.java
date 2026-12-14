package app.nai.pocketlibrary;

import android.content.res.AssetManager;
import android.util.Base64;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.Semaphore;
import java.util.zip.CRC32;

/** A request is always a numeric row in the bundled index. No remote URLs come from the WebView. */
final class HfStudies {
    private static final String NAIA = "8f951e715eecb9c79276a2264de1e8a2bc72e863";
    private static final String ARCA = "829c06e55f06516bf581697138cca83dcd015764";
    private static final String N = "https://huggingface.co/baqu2213/PoemForSmallFThings/resolve/" + NAIA + "/NAIA/2026/";
    private static final String A = "https://huggingface.co/datasets/okawaritsuika/nai-shared-styles/resolve/" + ARCA + "/";
    private static final String[] TYPES = {"image/webp", "image/webp", "application/json", "image/jpeg", "image/png"};
    private static final Semaphore DOWNLOADS = new Semaphore(4);
    private static byte[] map;

    static final class Archive {
        final String url, commit;
        final int size;
        private Archive(String url, String commit, int size) {
            this.url = url; this.commit = commit; this.size = size;
        }
    }

    static final class Entry {
        final String type;
        final byte[] bytes;
        Entry(String type, byte[] bytes) { this.type = type; this.bytes = bytes; }
    }

    private static Archive archive(byte key) throws IOException {
        switch (key) {
            case 'v': return new Archive(N+"NAIA_style_variants_261026.json", NAIA, 374610152);
            case 'c': return new Archive(N+"NAIA_character_pack_261022.json", NAIA, 439178778);
            case 'b': return new Archive(A+"style_test_d79b7ac88db758808a2cf316913635a6.zip", ARCA, 89203542);
            case 'f': return new Archive(A+"style_test_285f61b81a664dfd8ccbbbd0988d4a9c.zip", ARCA, 129311667);
            case 'm': return new Archive(A+"style_test_aa58a002e8df4e069aa1e0a9888db2c3.zip", ARCA, 120417411);
            case 'd': return new Archive(A+"dictionary-images-webp-q90-v1.zip", ARCA, 139530777);
            default: throw new IOException("无效的图包");
        }
    }

    private static synchronized ByteBuffer row(AssetManager assets, int id) throws IOException {
        if (map == null) {
            try (DataInputStream stream = new DataInputStream(assets.open("studies/hf-map.bin"))) {
                int size = stream.available();
                if (size <= 0 || size > 2 * 1024 * 1024 || size % 14 != 0) throw new IOException("资源索引无效");
                byte[] raw = new byte[size];
                stream.readFully(raw);
                map = raw;
            }
        }
        if (id < 0 || id >= map.length / 14) throw new IOException("无此资源");
        return ByteBuffer.wrap(map, id * 14, 14);
    }

    private static boolean valid(byte[] bytes, int length, int sum) {
        if (bytes == null || bytes.length != length) return false;
        CRC32 crc = new CRC32(); crc.update(bytes);
        return (int)crc.getValue() == sum;
    }

    static Entry get(AssetManager assets, PackPhotoCache cache, int id) throws IOException {
        ByteBuffer r = row(assets, id);
        Archive archive = archive(r.get());
        int type = r.get(), offset = r.getInt(), length = r.getInt(), sum = r.getInt();
        if (type < 0 || type >= TYPES.length || length <= 0 || length > 3 * 1024 * 1024 ||
                offset < 0 || offset > archive.size - length) throw new IOException("切片范围无效");
        String token = archive.url + ":" + offset + ":" + length + ":" + sum;
        String key;
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(64);
            for (byte b : hash) hex.append(Integer.toHexString((b & 255) | 256).substring(1));
            key = hex.toString();
        } catch (NoSuchAlgorithmException e) { throw new IOException(e); }
        byte[] data = type == 2 ? null : cache.get(key, length);
        if (!valid(data, length, sum)) {
            try { DOWNLOADS.acquire(); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IOException(e); }
            try { data = SharedStyleRemote.studyRange(archive, offset, length); }
            finally { DOWNLOADS.release(); }
            if (!valid(data, length, sum)) throw new IOException("数据不完整");
            if (type != 2) cache.put(key, data);
        }
        if (type == 1) data = Base64.decode(data, Base64.DEFAULT);
        if (type != 2 && !TYPES[type].equals(NaxLibrary.imageType(data))) throw new IOException("图片格式不符");
        return new Entry(TYPES[type], data);
    }
}
