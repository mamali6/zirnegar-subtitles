// Offline Storage Manager (IndexedDB + Cache Storage size estimation & selective cleanup)

export interface StorageReport {
  totalUsedBytes: number;
  quotaBytes: number;
  cachesBreakdown: Array<{ name: string; label: string; bytes: number; entries: number }>;
}

const CACHE_LABELS: Record<string, string> = {
  'zirnegar-asr-models-v1': 'مدل‌های تشخیص گفتار (TinyASR)',
  'zirnegar-translate-models-v1': 'مدل‌های مترجم آفلاین (TinyTranslate)',
};

export async function inspectStorageUsage(): Promise<StorageReport> {
  let totalUsedBytes = 0;
  let quotaBytes = 0;

  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      totalUsedBytes = est.usage || 0;
      quotaBytes = est.quota || 0;
    }
  } catch {
    // ignore
  }

  const cachesBreakdown: StorageReport['cachesBreakdown'] = [];
  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        let bytes = 0;
        for (const req of keys) {
          try {
            const res = await cache.match(req);
            if (!res) continue;
            const cl = Number(res.headers.get('content-length'));
            if (Number.isFinite(cl) && cl > 0) {
              bytes += cl;
            } else {
              const b = await res.clone().blob();
              bytes += b.size;
            }
          } catch {
            // ignore
          }
        }
        cachesBreakdown.push({
          name,
          label: CACHE_LABELS[name] || (name.startsWith('zirnegar-app-') ? 'هسته و فونت‌های اپ (PWA)' : name),
          bytes,
          entries: keys.length,
        });
      }
    } catch {
      // ignore
    }
  }

  return { totalUsedBytes, quotaBytes, cachesBreakdown };
}

export function formatBytesFa(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
