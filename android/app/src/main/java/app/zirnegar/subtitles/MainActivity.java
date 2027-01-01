package app.zirnegar.subtitles;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLException;
import com.yausername.youtubedl_android.YoutubeDLRequest;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import kotlin.Unit;

public class MainActivity extends BridgeActivity {
    private static final Pattern URL_PATTERN = Pattern.compile("(https?://[^\\s\"'<>]+)", Pattern.CASE_INSENSITIVE);

    private String pendingShareJson = null;
    private volatile boolean ytdlpInitialized = false;
    private volatile String activeDownloadJobId = null;

    private final ExecutorService ytdlExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService auxExecutor = Executors.newSingleThreadExecutor();

    private static class PendingStream {
        final OutputStream out;
        final String safeName;
        final File tempFile;

        PendingStream(OutputStream out, String safeName) {
            this(out, safeName, null);
        }

        PendingStream(OutputStream out, String safeName, File tempFile) {
            this.out = out;
            this.safeName = safeName;
            this.tempFile = tempFile;
        }
    }

    private final Map<String, PendingStream> activeSaves = new ConcurrentHashMap<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new ZirnegarNativeBridge(), "ZirnegarAndroid");
        }

        // Pre-warm yt-dlp + FFmpeg and prune stale cached downloads off the UI thread
        ytdlExecutor.execute(() -> {
            pruneOldDownloads();
            try {
                ensureYtDlpReady();
            } catch (Exception ignored) {
            }
        });

        handleShareIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent, true);
    }

    @Override
    public void onDestroy() {
        String job = activeDownloadJobId;
        if (job != null) {
            try {
                YoutubeDL.getInstance().destroyProcessById(job);
            } catch (Exception ignored) {
            }
        }
        ytdlExecutor.shutdownNow();
        auxExecutor.shutdownNow();
        for (PendingStream ps : activeSaves.values()) {
            try {
                ps.out.close();
            } catch (Exception ignored) {
            }
        }
        activeSaves.clear();
        super.onDestroy();
    }

    private synchronized void ensureYtDlpReady() throws YoutubeDLException {
        if (ytdlpInitialized) return;
        YoutubeDL.getInstance().init(getApplicationContext());
        FFmpeg.getInstance().init(getApplicationContext());
        ytdlpInitialized = true;
    }

    private File getYtdlCacheRoot() {
        File dir = new File(getCacheDir(), "ytdl");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File getTtsCacheRoot() {
        File dir = new File(getCacheDir(), "tts");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File getFfWorkRoot() {
        File dir = new File(getCacheDir(), "ffwork");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private int runBundledFfmpeg(List<String> args, StringBuilder errOut) throws Exception {
        ensureYtDlpReady();
        File binDir = new File(getApplicationInfo().nativeLibraryDir);
        File ffmpegBin = new File(binDir, "libffmpeg.so");
        File baseDir = new File(getNoBackupFilesDir(), "youtubedl-android");
        File pkgs = new File(baseDir, "packages");
        String ldPath = new File(pkgs, "ffmpeg/usr/lib").getAbsolutePath()
                + ":" + new File(pkgs, "python/usr/lib").getAbsolutePath();

        List<String> cmd = new ArrayList<>();
        cmd.add(ffmpegBin.getAbsolutePath());
        cmd.addAll(args);

        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.environment().put("LD_LIBRARY_PATH", ldPath);
        pb.environment().put("TMPDIR", getCacheDir().getAbsolutePath());
        pb.redirectErrorStream(true);
        Process p = pb.start();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (errOut.length() < 4000) errOut.append(line).append('\n');
            }
        }
        return p.waitFor();
    }

    private void pruneOldDownloads() {
        try {
            File root = getYtdlCacheRoot();
            File[] children = root.listFiles();
            if (children == null) return;
            long cutoff = System.currentTimeMillis() - (6L * 60L * 60L * 1000L);
            for (File child : children) {
                if (child.lastModified() < cutoff) {
                    deleteRecursively(child);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursively(c);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private void dispatchJsEvent(String eventName, JSONObject detail) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        String safeJson = detail.toString()
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
        final String js = "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(eventName)
                + ", { detail: " + safeJson + " }));";
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private String extractFirstUrl(String text) {
        if (text == null || text.trim().isEmpty()) return null;
        Matcher m = URL_PATTERN.matcher(text);
        if (!m.find()) return null;
        String url = m.group(1);
        if (url == null) return null;
        while (url.endsWith(")") || url.endsWith("]") || url.endsWith(".") || url.endsWith(",") || url.endsWith(";")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    private void handleShareIntent(Intent intent, boolean notifyWeb) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        try {
            JSONObject payload = new JSONObject();
            JSONArray filesArr = new JSONArray();

            ArrayList<Uri> uris = new ArrayList<>();
            if (Intent.ACTION_SEND.equals(action)) {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (single != null) uris.add(single);
            } else {
                ArrayList<Uri> multi = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (multi != null) uris.addAll(multi);
            }

            ContentResolver cr = getContentResolver();
            for (int i = 0; i < uris.size(); i++) {
                Uri u = uris.get(i);
                if (u == null) continue;
                String mime = cr.getType(u);
                if (mime == null) mime = intent.getType();
                if (mime == null) mime = "application/octet-stream";
                String name = queryFileName(cr, u, "shared_" + (i + 1));

                byte[] bytes = readUriBytes(cr, u, 45 * 1024 * 1024);
                if (bytes != null && bytes.length > 0) {
                    JSONObject item = new JSONObject();
                    item.put("name", name);
                    item.put("mime", mime);
                    item.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                    filesArr.put(item);
                }
            }

            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (sharedText == null || sharedText.trim().isEmpty()) {
                sharedText = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            }
            String sharedUrl = extractFirstUrl(sharedText);

            boolean hasContent = false;
            if (filesArr.length() > 0) {
                payload.put("files", filesArr);
                hasContent = true;
            }
            if (sharedUrl != null && !sharedUrl.isEmpty()) {
                payload.put("sharedUrl", sharedUrl);
                hasContent = true;
            }

            if (hasContent) {
                pendingShareJson = payload.toString();

                if (notifyWeb && getBridge() != null && getBridge().getWebView() != null) {
                    runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new Event('zirnegar-native-share'));", null));
                }
            }
        } catch (Exception ignored) {
        }
    }

    private String queryFileName(ContentResolver cr, Uri uri, String fallback) {
        try (Cursor cursor = cr.query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private byte[] readUriBytes(ContentResolver cr, Uri uri, int maxBytes) {
        try (InputStream is = cr.openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int total = 0;
            int n;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) break;
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    private OutputStream openDownloadStream(String safeName, String mime) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Zirnegar");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return null;
            return getContentResolver().openOutputStream(uri);
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Zirnegar");
            if (!dir.exists()) dir.mkdirs();
            File out = new File(dir, safeName);
            return new FileOutputStream(out);
        }
    }

    private File findOutputMediaFile(File jobDir) {
        File[] files = jobDir.listFiles();
        if (files == null) return null;
        File best = null;
        for (File f : files) {
            if (!f.isFile()) continue;
            String n = f.getName().toLowerCase(Locale.ROOT);
            if (n.endsWith(".part") || n.endsWith(".ytdl") || n.endsWith(".temp") || n.endsWith(".jpg") || n.endsWith(".webp") || n.endsWith(".json")) {
                continue;
            }
            if (best == null || f.length() > best.length()) {
                best = f;
            }
        }
        return best;
    }

    private String guessMediaMime(String fileName) {
        String lower = fileName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".opus") || lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".wav")) return "audio/wav";
        return "video/mp4";
    }

    private String readTitleFromInfoJson(File jobDir) {
        try {
            File[] files = jobDir.listFiles();
            if (files == null) return "";
            for (File f : files) {
                if (f.isFile() && f.getName().endsWith(".info.json")) {
                    byte[] data = new byte[(int) Math.min(f.length(), 256 * 1024)];
                    try (FileInputStream fis = new FileInputStream(f)) {
                        int n = fis.read(data);
                        if (n > 0) {
                            JSONObject obj = new JSONObject(new String(data, 0, n, StandardCharsets.UTF_8));
                            String title = obj.optString("title", "").trim();
                            if (!title.isEmpty()) return title;
                            String desc = obj.optString("description", "").trim();
                            if (!desc.isEmpty()) {
                                String firstLine = desc.split("\\r?\\n")[0].trim();
                                return firstLine.length() > 60 ? firstLine.substring(0, 60) : firstLine;
                            }
                        }
                    } finally {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private String cleanYtDlpError(Throwable err) {
        String raw = err != null && err.getMessage() != null ? err.getMessage() : "Download failed";
        String[] lines = raw.split("\\r?\\n");
        for (int i = lines.length - 1; i >= 0; i--) {
            String l = lines[i].trim();
            if (l.startsWith("ERROR:")) {
                return l.substring("ERROR:".length()).trim();
            }
        }
        return raw.length() > 260 ? raw.substring(0, 260) : raw;
    }

    private class ZirnegarNativeBridge {
        @JavascriptInterface
        public String consumePendingShare() {
            String data = pendingShareJson;
            pendingShareJson = null;
            return data != null ? data : "";
        }

        @JavascriptInterface
        public boolean hasVideoDownloader() {
            return true;
        }

        @JavascriptInterface
        public String getYtDlpVersion() {
            try {
                String v = YoutubeDL.getInstance().version(getApplicationContext());
                return v != null ? v : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String startVideoDownload(String rawUrl, String quality) {
            final String cleanUrl = extractFirstUrl(rawUrl);
            if (cleanUrl == null || cleanUrl.isEmpty()) {
                return "";
            }

            final String jobId = "ytdl_" + UUID.randomUUID().toString().substring(0, 8);
            final String q = (quality == null || quality.trim().isEmpty()) ? "720p" : quality.trim().toLowerCase(Locale.ROOT);
            activeDownloadJobId = jobId;

            ytdlExecutor.execute(() -> {
                File jobDir = new File(getYtdlCacheRoot(), jobId);
                try {
                    JSONObject initEv = new JSONObject();
                    initEv.put("type", "status");
                    initEv.put("jobId", jobId);
                    initEv.put("stage", "init");
                    initEv.put("percent", 0);
                    initEv.put("etaSec", -1);
                    initEv.put("line", "");
                    dispatchJsEvent("zirnegar-ytdl-event", initEv);

                    ensureYtDlpReady();

                    if (!jobDir.exists()) jobDir.mkdirs();

                    JSONObject fetchEv = new JSONObject();
                    fetchEv.put("type", "status");
                    fetchEv.put("jobId", jobId);
                    fetchEv.put("stage", "fetching");
                    fetchEv.put("percent", 2);
                    fetchEv.put("etaSec", -1);
                    fetchEv.put("line", "");
                    dispatchJsEvent("zirnegar-ytdl-event", fetchEv);

                    YoutubeDLRequest request = new YoutubeDLRequest(cleanUrl);
                    request.addOption("--no-playlist");
                    request.addOption("--no-mtime");
                    request.addOption("--write-info-json");
                    request.addOption("--socket-timeout", "25");
                    request.addOption("--retries", "3");
                    request.addOption("--newline");
                    request.addOption("--progress");
                    request.addOption("-o", new File(jobDir, "media.%(ext)s").getAbsolutePath());

                    if ("audio".equals(q)) {
                        request.addOption("-f", "bestaudio[ext=m4a]/bestaudio/best");
                        request.addOption("-x");
                        request.addOption("--audio-format", "m4a");
                    } else if ("1080p".equals(q)) {
                        request.addOption("-f", "bestvideo[height<=1080][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best");
                        request.addOption("--merge-output-format", "mp4");
                    } else if ("best".equals(q)) {
                        request.addOption("-f", "bestvideo[vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best");
                        request.addOption("--merge-output-format", "mp4");
                    } else {
                        // Default 720p fast H.264 MP4
                        request.addOption("-f", "bestvideo[height<=720][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best");
                        request.addOption("--merge-output-format", "mp4");
                    }

                    final AtomicLong lastEmitMs = new AtomicLong(0);

                    YoutubeDL.getInstance().execute(request, jobId, (Float progress, Long etaInSeconds, String line) -> {
                        try {
                            long now = System.currentTimeMillis();
                            String safeLine = line != null ? line : "";
                            boolean isMerge = safeLine.contains("[Merger]") || safeLine.contains("[ExtractAudio]") || safeLine.contains("[Fixup");
                            if (!isMerge && now - lastEmitMs.get() < 220 && (progress == null || progress < 99.5f)) {
                                return Unit.INSTANCE;
                            }
                            lastEmitMs.set(now);

                            JSONObject ev = new JSONObject();
                            ev.put("type", "status");
                            ev.put("jobId", jobId);
                            ev.put("stage", isMerge ? "merging" : "downloading");
                            ev.put("percent", progress != null && progress >= 0 ? Math.min(100, Math.round(progress)) : -1);
                            ev.put("etaSec", etaInSeconds != null ? etaInSeconds : -1);
                            ev.put("line", safeLine.length() > 140 ? safeLine.substring(0, 140) : safeLine);
                            dispatchJsEvent("zirnegar-ytdl-event", ev);
                        } catch (Exception ignored) {
                        }
                        return Unit.INSTANCE;
                    });

                    File outFile = findOutputMediaFile(jobDir);
                    if (outFile == null || outFile.length() == 0) {
                        throw new RuntimeException("فایل ویدیو پس از دانلود پیدا نشد.");
                    }

                    String diskName = outFile.getName();
                    String ext = diskName.contains(".") ? diskName.substring(diskName.lastIndexOf('.')) : ".mp4";
                    String metaTitle = readTitleFromInfoJson(jobDir);
                    String title = !metaTitle.isEmpty() ? metaTitle : ("video-" + jobId.replace("ytdl_", ""));
                    if (title.length() > 80) title = title.substring(0, 80).trim();
                    String safeFileName = title.replaceAll("[\\\\/:*?\"<>|\\r\\n]+", " ").trim();
                    if (safeFileName.isEmpty()) safeFileName = "downloaded-video";
                    safeFileName = safeFileName + ext;

                    JSONObject doneEv = new JSONObject();
                    doneEv.put("type", "done");
                    doneEv.put("jobId", jobId);
                    doneEv.put("filePath", outFile.getAbsolutePath());
                    doneEv.put("fileName", safeFileName);
                    doneEv.put("title", title);
                    doneEv.put("mime", guessMediaMime(diskName));
                    doneEv.put("sizeBytes", outFile.length());
                    dispatchJsEvent("zirnegar-ytdl-event", doneEv);
                } catch (YoutubeDL.CanceledException ce) {
                    deleteRecursively(jobDir);
                    try {
                        JSONObject ev = new JSONObject();
                        ev.put("type", "cancelled");
                        ev.put("jobId", jobId);
                        dispatchJsEvent("zirnegar-ytdl-event", ev);
                    } catch (Exception ignored) {
                    }
                } catch (Exception e) {
                    deleteRecursively(jobDir);
                    try {
                        JSONObject ev = new JSONObject();
                        ev.put("type", "error");
                        ev.put("jobId", jobId);
                        ev.put("message", cleanYtDlpError(e));
                        dispatchJsEvent("zirnegar-ytdl-event", ev);
                    } catch (Exception ignored) {
                    }
                } finally {
                    if (jobId.equals(activeDownloadJobId)) {
                        activeDownloadJobId = null;
                    }
                }
            });

            return jobId;
        }

        @JavascriptInterface
        public boolean cancelVideoDownload(String jobId) {
            if (jobId == null || jobId.isEmpty()) return false;
            try {
                return YoutubeDL.getInstance().destroyProcessById(jobId);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String readDownloadedFileChunk(String filePath, long offset, int length) {
            if (filePath == null || filePath.isEmpty() || length <= 0 || offset < 0) return "";
            try {
                File ytdlRoot = getYtdlCacheRoot().getCanonicalFile();
                File ttsRoot = getTtsCacheRoot().getCanonicalFile();
                File target = new File(filePath).getCanonicalFile();
                boolean allowed = target.getPath().startsWith(ytdlRoot.getPath())
                        || target.getPath().startsWith(ttsRoot.getPath());
                if (!allowed || !target.isFile()) return "";
                int clampedLen = Math.min(length, 2 * 1024 * 1024);
                try (RandomAccessFile raf = new RandomAccessFile(target, "r")) {
                    if (offset >= raf.length()) return "";
                    raf.seek(offset);
                    byte[] buf = new byte[clampedLen];
                    int read = raf.read(buf);
                    if (read <= 0) return "";
                    return Base64.encodeToString(buf, 0, read, Base64.NO_WRAP);
                }
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void deleteDownloadedFile(String filePath) {
            if (filePath == null || filePath.isEmpty()) return;
            auxExecutor.execute(() -> {
                try {
                    File ytdlRoot = getYtdlCacheRoot().getCanonicalFile();
                    File ttsRoot = getTtsCacheRoot().getCanonicalFile();
                    File target = new File(filePath).getCanonicalFile();
                    File matchedRoot = target.getPath().startsWith(ytdlRoot.getPath())
                            ? ytdlRoot
                            : target.getPath().startsWith(ttsRoot.getPath()) ? ttsRoot : null;
                    if (matchedRoot == null) return;
                    File parent = target.getParentFile();
                    if (parent != null && !parent.equals(matchedRoot) && parent.getPath().startsWith(matchedRoot.getPath())) {
                        deleteRecursively(parent);
                    } else {
                        deleteRecursively(target);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean hasNativeTts() {
            return true;
        }

        @JavascriptInterface
        public boolean hasNativeFfmpeg() {
            return true;
        }

        @JavascriptInterface
        public String synthesizeTtsCues(String cuesJson, String langTag, float speechRate) {
            final String jobId = "tts_" + UUID.randomUUID().toString().substring(0, 8);
            auxExecutor.execute(() -> {
                File jobDir = new File(getTtsCacheRoot(), jobId);
                if (!jobDir.exists()) jobDir.mkdirs();
                final TextToSpeech[] ttsHolder = new TextToSpeech[1];
                try {
                    JSONArray cues = new JSONArray(cuesJson);
                    final CountDownLatch initLatch = new CountDownLatch(1);
                    final AtomicBoolean initOk = new AtomicBoolean(false);

                    runOnUiThread(() -> ttsHolder[0] = new TextToSpeech(getApplicationContext(), status -> {
                        initOk.set(status == TextToSpeech.SUCCESS);
                        initLatch.countDown();
                    }));

                    if (!initLatch.await(8, TimeUnit.SECONDS) || !initOk.get() || ttsHolder[0] == null) {
                        throw new RuntimeException("موتور Text-to-Speech اندروید آماده نشد.");
                    }

                    TextToSpeech tts = ttsHolder[0];
                    Locale locale = Locale.forLanguageTag(langTag != null && !langTag.isEmpty() ? langTag : "fa-IR");
                    int langRes = tts.setLanguage(locale);
                    if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                        String base = locale.getLanguage();
                        langRes = tts.setLanguage(new Locale(base));
                    }
                    if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                        throw new RuntimeException("بسته صوتی زبان «" + langTag + "» در تنظیمات Text-to-Speech گوشی نصب نیست (Settings → Text-to-Speech).");
                    }

                    tts.setSpeechRate(Math.max(0.6f, Math.min(1.6f, speechRate)));
                    JSONArray outItems = new JSONArray();
                    int total = cues.length();

                    for (int i = 0; i < total; i++) {
                        JSONObject c = cues.getJSONObject(i);
                        int id = c.getInt("id");
                        double start = c.getDouble("start");
                        double end = c.getDouble("end");
                        String text = c.optString("text", "").trim();
                        if (text.isEmpty()) continue;

                        File wavFile = new File(jobDir, "cue_" + id + ".wav");
                        final String uttId = jobId + "_" + id;
                        final CountDownLatch uttLatch = new CountDownLatch(1);

                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override
                            public void onStart(String utteranceId) {
                            }

                            @Override
                            public void onDone(String utteranceId) {
                                if (uttId.equals(utteranceId)) uttLatch.countDown();
                            }

                            @Override
                            public void onError(String utteranceId) {
                                if (uttId.equals(utteranceId)) uttLatch.countDown();
                            }
                        });

                        Bundle params = new Bundle();
                        params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, uttId);
                        tts.synthesizeToFile(text, params, wavFile, uttId);
                        uttLatch.await(14, TimeUnit.SECONDS);

                        if (wavFile.exists() && wavFile.length() > 44) {
                            JSONObject item = new JSONObject();
                            item.put("id", id);
                            item.put("start", start);
                            item.put("end", end);
                            item.put("filePath", wavFile.getAbsolutePath());
                            item.put("sizeBytes", wavFile.length());
                            outItems.put(item);
                        }

                        JSONObject prog = new JSONObject();
                        prog.put("type", "progress");
                        prog.put("jobId", jobId);
                        prog.put("done", i + 1);
                        prog.put("total", total);
                        dispatchJsEvent("zirnegar-tts-event", prog);
                    }

                    JSONObject doneEv = new JSONObject();
                    doneEv.put("type", "done");
                    doneEv.put("jobId", jobId);
                    doneEv.put("dirPath", jobDir.getAbsolutePath());
                    doneEv.put("items", outItems);
                    dispatchJsEvent("zirnegar-tts-event", doneEv);
                } catch (Exception e) {
                    deleteRecursively(jobDir);
                    try {
                        JSONObject errEv = new JSONObject();
                        errEv.put("type", "error");
                        errEv.put("jobId", jobId);
                        errEv.put("message", e.getMessage() != null ? e.getMessage() : "TTS synthesis failed");
                        dispatchJsEvent("zirnegar-tts-event", errEv);
                    } catch (Exception ignored) {
                    }
                } finally {
                    if (ttsHolder[0] != null) {
                        try {
                            ttsHolder[0].stop();
                            ttsHolder[0].shutdown();
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
            return jobId;
        }

        @JavascriptInterface
        public String startTempUpload(String ext) {
            try {
                String cleanExt = (ext == null || ext.trim().isEmpty()) ? "mp4" : ext.replaceAll("[^a-zA-Z0-9]", "");
                if (cleanExt.isEmpty()) cleanExt = "mp4";
                String token = "ff_" + UUID.randomUUID().toString().substring(0, 8);
                File jobDir = new File(getFfWorkRoot(), token);
                if (!jobDir.exists()) jobDir.mkdirs();
                File inFile = new File(jobDir, "input." + cleanExt);
                OutputStream os = new FileOutputStream(inFile);
                activeSaves.put(token, new PendingStream(os, inFile.getName(), inFile));
                return token;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean runNativeFfmpegTool(String token, String toolMode, String outputFileName) {
            PendingStream ps = activeSaves.remove(token);
            if (ps == null || ps.tempFile == null) return false;
            try {
                ps.out.flush();
                ps.out.close();
            } catch (Exception ignored) {
            }

            final File inFile = ps.tempFile;
            final File jobDir = inFile.getParentFile();
            final String mode = toolMode != null ? toolMode.trim().toLowerCase(Locale.ROOT) : "mp3";
            final String safeOutBase = (outputFileName == null || outputFileName.trim().isEmpty())
                    ? "zirnegar-output"
                    : outputFileName.replaceAll("[\\\\/:*?\"<>|]", "_").replaceFirst("\\.[^.]+$", "");

            auxExecutor.execute(() -> {
                try {
                    String outExt = "mp4";
                    String outMime = "video/mp4";
                    File outFile;
                    StringBuilder logs = new StringBuilder();
                    int code;

                    if ("mp3".equals(mode)) {
                        outExt = "mp3";
                        outMime = "audio/mpeg";
                        outFile = new File(jobDir, "out.mp3");
                        List<String> args = new ArrayList<>();
                        args.add("-y");
                        args.add("-i");
                        args.add(inFile.getAbsolutePath());
                        args.add("-vn");
                        args.add("-c:a");
                        args.add("libmp3lame");
                        args.add("-q:a");
                        args.add("2");
                        args.add(outFile.getAbsolutePath());
                        code = runBundledFfmpeg(args, logs);
                        if (code != 0 || !outFile.exists() || outFile.length() == 0) {
                            // Automatic fallback to universal AAC M4A if libmp3lame unavailable
                            outExt = "m4a";
                            outMime = "audio/mp4";
                            outFile = new File(jobDir, "out.m4a");
                            List<String> fb = new ArrayList<>();
                            fb.add("-y");
                            fb.add("-i");
                            fb.add(inFile.getAbsolutePath());
                            fb.add("-vn");
                            fb.add("-c:a");
                            fb.add("aac");
                            fb.add("-b:a");
                            fb.add("192k");
                            fb.add(outFile.getAbsolutePath());
                            code = runBundledFfmpeg(fb, logs);
                        }
                    } else if ("m4a".equals(mode)) {
                        outExt = "m4a";
                        outMime = "audio/mp4";
                        outFile = new File(jobDir, "out.m4a");
                        List<String> args = new ArrayList<>();
                        args.add("-y");
                        args.add("-i");
                        args.add(inFile.getAbsolutePath());
                        args.add("-vn");
                        args.add("-c:a");
                        args.add("aac");
                        args.add("-b:a");
                        args.add("192k");
                        args.add(outFile.getAbsolutePath());
                        code = runBundledFfmpeg(args, logs);
                    } else {
                        boolean compact = "compress-compact".equals(mode);
                        outFile = new File(jobDir, "out.mp4");
                        List<String> args = new ArrayList<>();
                        args.add("-y");
                        args.add("-i");
                        args.add(inFile.getAbsolutePath());
                        args.add("-vf");
                        args.add(compact ? "scale='min(854,iw)':-2" : "scale='min(1280,iw)':-2");
                        args.add("-c:v");
                        args.add("libx264");
                        args.add("-preset");
                        args.add("veryfast");
                        args.add("-crf");
                        args.add(compact ? "29" : "25");
                        args.add("-c:a");
                        args.add("aac");
                        args.add("-b:a");
                        args.add(compact ? "96k" : "128k");
                        args.add("-movflags");
                        args.add("+faststart");
                        args.add(outFile.getAbsolutePath());
                        code = runBundledFfmpeg(args, logs);
                        if (code != 0 || !outFile.exists() || outFile.length() == 0) {
                            List<String> fb = new ArrayList<>();
                            fb.add("-y");
                            fb.add("-i");
                            fb.add(inFile.getAbsolutePath());
                            fb.add("-vf");
                            fb.add(compact ? "scale='min(854,iw)':-2" : "scale='min(1280,iw)':-2");
                            fb.add("-c:v");
                            fb.add("mpeg4");
                            fb.add("-q:v");
                            fb.add(compact ? "7" : "5");
                            fb.add("-c:a");
                            fb.add("aac");
                            fb.add("-b:a");
                            fb.add("128k");
                            fb.add(outFile.getAbsolutePath());
                            code = runBundledFfmpeg(fb, logs);
                        }
                    }

                    if (code != 0 || !outFile.exists() || outFile.length() == 0) {
                        throw new RuntimeException("FFmpeg failed (code " + code + ")");
                    }

                    String finalName = safeOutBase + "." + outExt;
                    try (FileInputStream fis = new FileInputStream(outFile);
                         OutputStream dst = openDownloadStream(finalName, outMime)) {
                        if (dst == null) throw new RuntimeException("Could not open Downloads folder");
                        byte[] buf = new byte[32768];
                        int n;
                        while ((n = fis.read(buf)) != -1) {
                            dst.write(buf, 0, n);
                        }
                        dst.flush();
                    }

                    long finalBytes = outFile.length();
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "ذخیره شد در Downloads/Zirnegar/" + finalName,
                            Toast.LENGTH_LONG
                    ).show());

                    JSONObject ev = new JSONObject();
                    ev.put("type", "done");
                    ev.put("token", token);
                    ev.put("fileName", finalName);
                    ev.put("sizeBytes", finalBytes);
                    dispatchJsEvent("zirnegar-ffmpeg-event", ev);
                } catch (Exception e) {
                    try {
                        JSONObject ev = new JSONObject();
                        ev.put("type", "error");
                        ev.put("token", token);
                        ev.put("message", e.getMessage() != null ? e.getMessage() : "FFmpeg error");
                        dispatchJsEvent("zirnegar-ffmpeg-event", ev);
                    } catch (Exception ignored) {
                    }
                } finally {
                    deleteRecursively(jobDir);
                }
            });
            return true;
        }

        @JavascriptInterface
        public void updateYtDlpEngine() {
            ytdlExecutor.execute(() -> {
                try {
                    ensureYtDlpReady();
                    YoutubeDL.UpdateStatus status = YoutubeDL.getInstance().updateYoutubeDL(
                            getApplicationContext(),
                            YoutubeDL.UpdateChannel._STABLE
                    );
                    String version = YoutubeDL.getInstance().version(getApplicationContext());
                    JSONObject ev = new JSONObject();
                    ev.put("status", status == YoutubeDL.UpdateStatus.DONE ? "done" : "up_to_date");
                    ev.put("version", version != null ? version : "");
                    dispatchJsEvent("zirnegar-ytdl-update", ev);
                } catch (Exception e) {
                    try {
                        JSONObject ev = new JSONObject();
                        ev.put("status", "error");
                        ev.put("message", cleanYtDlpError(e));
                        dispatchJsEvent("zirnegar-ytdl-update", ev);
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public String startChunkedSave(String filename, String mimeType) {
            try {
                String safeName = (filename == null || filename.trim().isEmpty())
                        ? "zirnegar-export"
                        : filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                String mime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;
                OutputStream os = openDownloadStream(safeName, mime);
                if (os == null) return "";
                String token = UUID.randomUUID().toString();
                activeSaves.put(token, new PendingStream(os, safeName));
                return token;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean appendChunk(String token, String base64Chunk) {
            PendingStream ps = activeSaves.get(token);
            if (ps == null) return false;
            try {
                byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
                ps.out.write(bytes);
                return true;
            } catch (Exception e) {
                try {
                    ps.out.close();
                } catch (Exception ignored) {
                }
                activeSaves.remove(token);
                return false;
            }
        }

        @JavascriptInterface
        public boolean finishChunkedSave(String token) {
            PendingStream ps = activeSaves.remove(token);
            if (ps == null) return false;
            try {
                ps.out.flush();
                ps.out.close();
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "ذخیره شد در Downloads/Zirnegar/" + ps.safeName,
                        Toast.LENGTH_LONG
                ).show());
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveFile(String base64Data, String filename, String mimeType) {
            String token = startChunkedSave(filename, mimeType);
            if (token.isEmpty()) return false;
            if (!appendChunk(token, base64Data)) return false;
            return finishChunkedSave(token);
        }
    }
}
