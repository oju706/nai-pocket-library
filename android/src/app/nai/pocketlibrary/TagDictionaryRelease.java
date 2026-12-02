package app.nai.pocketlibrary;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class TagDictionaryRelease {
    static final String REPO = "ffdkj/ffdkj-Danbooru_Tag-Chinese-English-Translation-Table";
    static final long MAX_BYTES = 100L * 1024 * 1024;
    private static final String API = "https://api.github.com/repos/" + REPO;
    private static final String RAW = "https://raw.githubusercontent.com/" + REPO + "/";
    private static final Pattern GIT_SHA = Pattern.compile("[a-f0-9]{40}");
    private static final Pattern FILENAME = Pattern.compile("tag-([0-9]{14})-([a-f0-9]{40})\\.sqlite");
    private static final DateTimeFormatter REVISION = DateTimeFormatter.ofPattern("uuuuMMddHHmmss", Locale.ROOT);
    static final TagDictionaryRelease BASELINE = new TagDictionaryRelease(
            "20261201192439", "9364e1b117b211234ef2b0f9c8aa457739e900c7", 25174016L,
            RAW + "650f41c0419a8575108cd789f7e664b017202124/tag.sqlite", "");

    final String revision;
    final String digest;
    final long bytes;
    final String url;
    private final String label;

    TagDictionaryRelease(String revision, String digest, long bytes, String url, String label) {
        this.revision = revision;
        this.digest = digest;
        this.bytes = bytes;
        this.url = url;
        this.label = label;
    }

    String version() {
        if (!label.isEmpty()) return label;
        return LocalDateTime.parse(revision, REVISION).plusHours(8).toLocalDate().toString();
    }

    String filename() {
        return "tag-" + revision + "-" + digest + ".sqlite";
    }

    MessageDigest checksum() throws IOException {
        try {
            if (digest.length() != 40) return MessageDigest.getInstance("SHA-256");
            MessageDigest git = MessageDigest.getInstance("SHA-1");
            git.update(("blob " + bytes + "\0").getBytes(StandardCharsets.UTF_8));
            return git;
        } catch (NoSuchAlgorithmException error) {
            throw new IOException("系统不支持词典校验。", error);
        }
    }

    static TagDictionaryRelease fromFile(File file) {
        Matcher match = FILENAME.matcher(file.getName());
        long bytes = file.length();
        if (!match.matches() || bytes <= 0 || bytes > MAX_BYTES) return null;
        try {
            LocalDateTime.parse(match.group(1), REVISION);
            return new TagDictionaryRelease(match.group(1), match.group(2), bytes, "", "");
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    static File installedFile(File directory) {
        File chosen = new File(directory, "tag.sqlite");
        File[] files = directory.listFiles(file -> file.isFile() && FILENAME.matcher(file.getName()).matches());
        if (files != null) {
            for (File file : files) {
                if (chosen.getName().compareTo(file.getName()) < 0 || "tag.sqlite".equals(chosen.getName())) {
                    chosen = file;
                }
            }
        }
        return chosen;
    }

    static void removeSnapshots(File directory, File keep) throws IOException {
        File[] files = directory.listFiles(file -> file.isFile()
                && ("tag.sqlite".equals(file.getName()) || FILENAME.matcher(file.getName()).matches()));
        if (files == null) return;
        for (File file : files) {
            if (!file.equals(keep) && !file.delete() && file.exists()) {
                throw new IOException("无法删除旧词典文件，请重试。");
            }
        }
    }

    static TagDictionaryRelease latest() throws IOException, JSONException {
        JSONArray commits = new JSONArray(metadata("/commits?sha=main&path=tag.sqlite&per_page=1"));
        if (commits.length() != 1) throw new IOException("词典仓库返回了无效的提交信息。");
        JSONObject head = commits.getJSONObject(0);
        String ref = head.getString("sha");
        if (!GIT_SHA.matcher(ref).matches()) throw new IOException("词典仓库返回了无效的提交信息。");
        String dateText = head.getJSONObject("commit").getJSONObject("committer").getString("date");
        final String revision;
        try {
            revision = REVISION.withZone(ZoneOffset.UTC).format(Instant.parse(dateText));
        } catch (DateTimeParseException error) {
            throw new IOException("词典仓库返回了无效的版本日期。", error);
        }
        JSONObject file = new JSONObject(metadata("/contents/tag.sqlite?ref=" + ref));
        String digest = file.getString("sha");
        long bytes = file.getLong("size");
        if (!"file".equals(file.optString("type")) || !GIT_SHA.matcher(digest).matches()
                || bytes <= 0 || bytes > MAX_BYTES) {
            throw new IOException("词典仓库返回了无效的文件信息。");
        }
        return new TagDictionaryRelease(revision, digest, bytes, RAW + ref + "/tag.sqlite", "");
    }

    private static String metadata(String path) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(API + path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/vnd.github.object+json");
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "NAI-Pocket-Library-Tag-Dictionary");
            int code = connection.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) throw new IOException("词典仓库返回 HTTP " + code + "。");
            try (InputStream input = connection.getInputStream()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (data.size() + read > 128 * 1024) throw new IOException("词典仓库返回的信息过长。");
                    data.write(buffer, 0, read);
                }
                return new String(data.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }
}
