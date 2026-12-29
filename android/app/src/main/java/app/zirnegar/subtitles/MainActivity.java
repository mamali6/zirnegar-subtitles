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
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends BridgeActivity {
    private String pendingShareJson = null;

    private static class PendingStream {
        final OutputStream out;
        final String safeName;
        PendingStream(OutputStream out, String safeName) {
            this.out = out;
            this.safeName = safeName;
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
        for (PendingStream ps : activeSaves.values()) {
            try { ps.out.close(); } catch (Exception ignored) {}
        }
        activeSaves.clear();
        super.onDestroy();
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

            if (filesArr.length() > 0) {
                payload.put("files", filesArr);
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

    private class ZirnegarNativeBridge {
        @JavascriptInterface
        public String consumePendingShare() {
            String data = pendingShareJson;
            pendingShareJson = null;
            return data != null ? data : "";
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
                try { ps.out.close(); } catch (Exception ignored) {}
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
