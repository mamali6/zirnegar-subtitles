export interface ZirnegarAndroidBridge {
  saveFile?: (base64: string, filename: string, mime: string) => boolean;
  startChunkedSave?: (filename: string, mime: string) => string;
  appendChunk?: (token: string, base64Chunk: string) => boolean;
  finishChunkedSave?: (token: string) => boolean;
  consumePendingShare?: () => string;
  hasVideoDownloader?: () => boolean;
  getYtDlpVersion?: () => string;
  startVideoDownload?: (url: string, quality: string) => string;
  cancelVideoDownload?: (jobId: string) => boolean;
  readDownloadedFileChunk?: (filePath: string, offset: number, length: number) => string;
  deleteDownloadedFile?: (filePath: string) => void;
  updateYtDlpEngine?: () => void;
  hasNativeTts?: () => boolean;
  synthesizeTtsCues?: (cuesJson: string, langTag: string, speechRate: number) => string;
  hasNativeFfmpeg?: () => boolean;
  startTempUpload?: (ext: string) => string;
  runNativeFfmpegTool?: (token: string, toolMode: string, outputFileName: string) => boolean;
}

export function getAndroidBridge(): ZirnegarAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { ZirnegarAndroid?: ZirnegarAndroidBridge }).ZirnegarAndroid || null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function downloadBlobSmart(blob: Blob, filename: string): Promise<boolean> {
  const bridge = getAndroidBridge();

  // Chunked streaming save for native Android APK (supports large HD hardsubbed videos up to hundreds of MB)
  if (bridge?.startChunkedSave && bridge.appendChunk && bridge.finishChunkedSave) {
    try {
      const token = bridge.startChunkedSave(filename, blob.type || 'application/octet-stream');
      if (token) {
        const CHUNK_BYTES = 1024 * 1024; // 1 MB per bridge call
        for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
          const slice = blob.slice(offset, Math.min(blob.size, offset + CHUNK_BYTES));
          const buf = new Uint8Array(await slice.arrayBuffer());
          const ok = bridge.appendChunk(token, uint8ToBase64(buf));
          if (!ok) throw new Error('chunk write failed');
        }
        const done = bridge.finishChunkedSave(token);
        if (done) return true;
      }
    } catch {
      // fall through
    }
  } else if (bridge?.saveFile && blob.size <= 35 * 1024 * 1024) {
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      if (bridge.saveFile(uint8ToBase64(buf), filename, blob.type || 'application/octet-stream')) {
        return true;
      }
    } catch {
      // fall through
    }
  }

  const isCapacitor = Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );
  if (isCapacitor && navigator.share && navigator.canShare) {
    try {
      const f = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: filename });
        return true;
      }
    } catch {
      // continue
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return true;
}

export function downloadTextSmart(content: string, filename: string, mime: string): Promise<boolean> {
  return downloadBlobSmart(new Blob([content], { type: mime }), filename);
}
