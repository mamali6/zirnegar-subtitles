import { downloadBlobSmart, getAndroidBridge } from './fileDownload';
import { encodeAudioBufferToWavBlob } from './audioFx';
import { isNativeCapacitor } from './resilientModelFetch';

export type NativeFfmpegToolMode = 'mp3' | 'm4a' | 'compress-720p' | 'compress-compact';

interface NativeFfmpegEvent {
  type: 'done' | 'error';
  token: string;
  fileName?: string;
  sizeBytes?: number;
  message?: string;
}

export function isNativeFfmpegAvailable(): boolean {
  return isNativeCapacitor() && Boolean(getAndroidBridge()?.hasNativeFfmpeg?.());
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Runs native Android FFmpeg directly on a Blob (fast multi-core MP3/M4A extraction or MP4 compression)
 * and saves output straight to Downloads/Zirnegar/.
 * On Web, gracefully falls back to offline WAV extraction for audio modes!
 */
export async function runFastMediaTool(
  mediaBlob: Blob,
  sourceFileName: string,
  mode: NativeFfmpegToolMode,
  onProgress?: (pct: number) => void
): Promise<{ fileName: string; sizeBytes: number }> {
  const safeBase = sourceFileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 56) || 'zirnegar';

  if (isNativeFfmpegAvailable()) {
    const bridge = getAndroidBridge()!;
    const ext = sourceFileName.split('.').pop() || 'mp4';
    const token = bridge.startTempUpload!(ext);
    if (!token) throw new Error('خطا در آماده‌سازی فایل موقت FFmpeg');

    const CHUNK = 1024 * 1024;
    for (let off = 0; off < mediaBlob.size; off += CHUNK) {
      const slice = mediaBlob.slice(off, Math.min(mediaBlob.size, off + CHUNK));
      const u8 = new Uint8Array(await slice.arrayBuffer());
      const ok = bridge.appendChunk!(token, uint8ToBase64(u8));
      if (!ok) throw new Error('خطا در ارسال فایل به FFmpeg');
      onProgress?.(Math.min(45, Math.round(((off + u8.byteLength) / Math.max(1, mediaBlob.size)) * 45)));
    }

    onProgress?.(55);
    const outLabel = mode.startsWith('compress') ? `${safeBase}-${mode === 'compress-compact' ? 'compact' : '720p'}` : safeBase;

    return await new Promise<{ fileName: string; sizeBytes: number }>((resolve, reject) => {
      const onEv = (ev: Event) => {
        const detail = (ev as CustomEvent<NativeFfmpegEvent>).detail;
        if (!detail || detail.token !== token) return;
        window.removeEventListener('zirnegar-ffmpeg-event', onEv);
        if (detail.type === 'error') {
          reject(new Error(detail.message || 'خطا در پردازش FFmpeg'));
        } else {
          onProgress?.(100);
          resolve({ fileName: detail.fileName || outLabel, sizeBytes: detail.sizeBytes || 0 });
        }
      };
      window.addEventListener('zirnegar-ffmpeg-event', onEv);
      const started = bridge.runNativeFfmpegTool!(token, mode, outLabel);
      if (!started) {
        window.removeEventListener('zirnegar-ffmpeg-event', onEv);
        reject(new Error('اجرای FFmpeg بومی ناموفق بود'));
      }
    });
  }

  // Web fallback for audio extraction (100% offline WAV via AudioContext)
  if (mode === 'mp3' || mode === 'm4a') {
    onProgress?.(25);
    const ac = new AudioContext();
    let decoded: AudioBuffer;
    try {
      decoded = await ac.decodeAudioData(await mediaBlob.arrayBuffer());
    } finally {
      await ac.close().catch(() => {});
    }
    onProgress?.(75);
    const wavBlob = encodeAudioBufferToWavBlob(decoded);
    const fileName = `${safeBase}-audio.wav`;
    await downloadBlobSmart(wavBlob, fileName);
    onProgress?.(100);
    return { fileName, sizeBytes: wavBlob.size };
  }

  throw new Error('فشرده‌ساز سریع FFmpeg مخصوص نسخه اندروید زیرنگار است (روی وب از گزینه «فشرده 2 Mbps» در ساخت ویدیو استفاده کنید).');
}
