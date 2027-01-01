import { Capacitor } from '@capacitor/core';
import { getAndroidBridge } from './fileDownload';
import { isNativeCapacitor } from './resilientModelFetch';

export type VideoDownloadQuality = '720p' | '1080p' | 'best' | 'audio';
export type LinkPlatform = 'youtube' | 'instagram' | 'tiktok' | 'x' | 'other';

export interface NativeDownloadProgress {
  stage: 'init' | 'fetching' | 'downloading' | 'merging' | 'loading';
  percent: number;
  etaSec: number;
  line: string;
}

export interface NativeDownloadResult {
  file: File;
  title: string;
  sizeBytes: number;
}

interface NativeYtDlEventDetail {
  type: 'status' | 'done' | 'error' | 'cancelled';
  jobId: string;
  stage?: 'init' | 'fetching' | 'downloading' | 'merging';
  percent?: number;
  etaSec?: number;
  line?: string;
  filePath?: string;
  fileName?: string;
  title?: string;
  mime?: string;
  sizeBytes?: number;
  message?: string;
}

interface NativeYtDlUpdateDetail {
  status: 'done' | 'up_to_date' | 'error';
  version?: string;
  message?: string;
}

export function isAndroidDownloaderAvailable(): boolean {
  return isNativeCapacitor() && Boolean(getAndroidBridge()?.hasVideoDownloader?.());
}

export function getNativeYtDlpVersion(): string {
  try {
    return getAndroidBridge()?.getYtDlpVersion?.() || '';
  } catch {
    return '';
  }
}

export function extractUrlFromText(raw: string): string {
  if (!raw) return '';
  const match = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return '';
  return match[0].replace(/[)\].,;]+$/, '');
}

export function detectLinkPlatform(rawUrl: string): LinkPlatform {
  const url = rawUrl.toLowerCase();
  if (url.includes('youtube.com') || url.includes('youtu.be') || url.includes('youtube-nocookie.com')) {
    return 'youtube';
  }
  if (url.includes('instagram.com') || url.includes('instagr.am')) {
    return 'instagram';
  }
  if (url.includes('tiktok.com')) {
    return 'tiktok';
  }
  if (url.includes('twitter.com') || url.includes('x.com')) {
    return 'x';
  }
  return 'other';
}

function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function readNativeCachedFileAsBlob(filePath: string, mime: string, expectedSize: number): Promise<Blob> {
  // Primary: zero-copy local Capacitor asset server stream (fast even for 200+ MB HD videos)
  try {
    const srcUrl = Capacitor.convertFileSrc(filePath);
    const res = await fetch(srcUrl);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) {
        return blob.type ? blob : new Blob([blob], { type: mime });
      }
    }
  } catch {
    // fall through to chunked bridge reader
  }

  // Fallback: chunked read via ZirnegarAndroid bridge
  const bridge = getAndroidBridge();
  if (!bridge?.readDownloadedFileChunk) {
    throw new Error('Could not read downloaded file from device cache.');
  }

  const parts: Uint8Array<ArrayBuffer>[] = [];
  const CHUNK = 1024 * 1024;
  let offset = 0;
  while (offset < expectedSize || expectedSize <= 0) {
    const b64 = bridge.readDownloadedFileChunk(filePath, offset, CHUNK);
    if (!b64) break;
    const bytes = base64ToUint8(b64);
    if (bytes.byteLength === 0) break;
    parts.push(bytes);
    offset += bytes.byteLength;
    if (bytes.byteLength < CHUNK) break;
  }

  if (parts.length === 0) {
    throw new Error('Downloaded video file was empty.');
  }
  return new Blob(parts, { type: mime });
}

export function startNativeVideoDownload(
  rawUrl: string,
  quality: VideoDownloadQuality,
  onProgress?: (p: NativeDownloadProgress) => void
): { promise: Promise<NativeDownloadResult>; cancel: () => void } {
  const bridge = getAndroidBridge();
  const cleanUrl = extractUrlFromText(rawUrl);

  if (!bridge?.startVideoDownload) {
    return {
      promise: Promise.reject(new Error('Native Android video downloader is not available on this platform.')),
      cancel: () => {},
    };
  }
  if (!cleanUrl) {
    return {
      promise: Promise.reject(new Error('لینک معتبری پیدا نشد. یک لینک کامل (https://...) وارد کنید.')),
      cancel: () => {},
    };
  }

  const jobId = bridge.startVideoDownload(cleanUrl, quality);
  if (!jobId) {
    return {
      promise: Promise.reject(new Error('شروع دانلود ناموفق بود. لطفاً لینک را بررسی کنید.')),
      cancel: () => {},
    };
  }

  let finished = false;

  const promise = new Promise<NativeDownloadResult>((resolve, reject) => {
    const onEvent = async (ev: Event) => {
      const detail = (ev as CustomEvent<NativeYtDlEventDetail>).detail;
      if (!detail || detail.jobId !== jobId) return;

      if (detail.type === 'status') {
        onProgress?.({
          stage: detail.stage || 'downloading',
          percent: typeof detail.percent === 'number' ? detail.percent : -1,
          etaSec: typeof detail.etaSec === 'number' ? detail.etaSec : -1,
          line: detail.line || '',
        });
        return;
      }

      finished = true;
      window.removeEventListener('zirnegar-ytdl-event', onEvent);

      if (detail.type === 'cancelled') {
        reject(new Error('CANCELLED'));
        return;
      }

      if (detail.type === 'error') {
        reject(new Error(detail.message || 'خطا در دانلود ویدیو از لینک.'));
        return;
      }

      if (detail.type === 'done' && detail.filePath) {
        try {
          onProgress?.({ stage: 'loading', percent: 100, etaSec: 0, line: '' });
          const mime = detail.mime || 'video/mp4';
          const blob = await readNativeCachedFileAsBlob(detail.filePath, mime, detail.sizeBytes || 0);
          const fileName = detail.fileName || 'downloaded-video.mp4';
          const file = new File([blob], fileName, { type: mime });
          resolve({
            file,
            title: detail.title || fileName.replace(/\.[^.]+$/, ''),
            sizeBytes: blob.size,
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        } finally {
          try {
            bridge.deleteDownloadedFile?.(detail.filePath);
          } catch {
            // ignore
          }
        }
      }
    };

    window.addEventListener('zirnegar-ytdl-event', onEvent);
  });

  const cancel = () => {
    if (!finished) {
      try {
        bridge.cancelVideoDownload?.(jobId);
      } catch {
        // ignore
      }
    }
  };

  return { promise, cancel };
}

export function updateNativeYtDlp(): Promise<NativeYtDlUpdateDetail> {
  const bridge = getAndroidBridge();
  if (!bridge?.updateYtDlpEngine) {
    return Promise.resolve({ status: 'error', message: 'Not available on web.' });
  }
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('zirnegar-ytdl-update', handler);
      resolve({ status: 'error', message: 'Update timed out. Check your internet / VPN connection.' });
    }, 60_000);

    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeYtDlUpdateDetail>).detail;
      window.clearTimeout(timer);
      window.removeEventListener('zirnegar-ytdl-update', handler);
      resolve(detail || { status: 'error', message: 'Unknown update error' });
    };

    window.addEventListener('zirnegar-ytdl-update', handler);
    bridge.updateYtDlpEngine!();
  });
}
