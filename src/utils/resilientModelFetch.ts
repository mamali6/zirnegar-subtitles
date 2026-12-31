// Ultra-resilient, resumable, chunked model downloader.
// - On Android APK (Capacitor): reads bundled local assets directly with 0 network.
// - On Web/PWA (Cloudflare Workers): reads pre-chunked ~9 MB static assets directly from
//   Cloudflare's HTTP/3 CDN (/cdn-models/...), caching EVERY chunk independently in Cache Storage
//   with automatic stall detection + 5x retry so downloads never restart from zero.

interface CdnManifestEntry {
  totalBytes: number;
  parts: string[];
}

interface CdnManifest {
  asr?: Record<string, CdnManifestEntry>;
  translate?: Record<string, CdnManifestEntry>;
}

let manifestPromise: Promise<CdnManifest | null> | null = null;

export function isNativeCapacitor(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );
}

const SHARED_CDN_ORIGIN = 'https://zirnegar-subtitles.dffdsasdasdas.workers.dev';

export function loadCdnManifest(): Promise<CdnManifest | null> {
  if (manifestPromise) return manifestPromise;
  const native = isNativeCapacitor();
  const manifestUrl = native ? `${SHARED_CDN_ORIGIN}/cdn-models/manifest.json` : '/cdn-models/manifest.json';
  manifestPromise = fetch(manifestUrl, { mode: native ? 'cors' : 'same-origin', cache: 'force-cache' })
    .then(async (res) => {
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) return null;
      const data = (await res.json()) as CdnManifest;
      if (native) {
        for (const grp of ['asr', 'translate'] as const) {
          const map = data[grp];
          if (!map) continue;
          for (const key of Object.keys(map)) {
            map[key].parts = map[key].parts.map((p) => (p.startsWith('http') ? p : `${SHARED_CDN_ORIGIN}${p}`));
          }
        }
      }
      return data;
    })
    .catch(() => null);
  return manifestPromise;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchSingleUrlWithStallRetry(
  url: string,
  expectedBytes: number,
  onBytes?: (loaded: number, total: number) => void,
  maxAttempts = 5
): Promise<ArrayBuffer> {
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const resetStall = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => controller.abort(), 30_000);
    };

    try {
      resetStall();
      const res = await fetch(url, { mode: 'cors', signal: controller.signal });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.includes('text/html')) {
        throw new Error(`HTTP ${res.status}`);
      }

      const total = Number(res.headers.get('content-length')) || expectedBytes;
      if (!res.body) {
        const buf = await res.arrayBuffer();
        if (stallTimer) clearTimeout(stallTimer);
        onBytes?.(buf.byteLength, total);
        return buf;
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
      onBytes?.(0, total);

      for (;;) {
        resetStall();
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          got += value.length;
          onBytes?.(got, total);
        }
      }

      if (stallTimer) clearTimeout(stallTimer);
      return await new Blob(chunks).arrayBuffer();
    } catch (err) {
      if (stallTimer) clearTimeout(stallTimer);
      lastErr = err;
      if (attempt < maxAttempts) {
        await sleep(600 * attempt);
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function fetchResilientModel(opts: {
  group: 'asr' | 'translate';
  fileName: string;
  primaryUrl: string;
  fallbackUrl: string;
  cacheName: string;
  expectedBytes: number;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<ArrayBuffer> {
  const { group, fileName, primaryUrl, fallbackUrl, cacheName, expectedBytes, onProgress } = opts;
  const native = isNativeCapacitor();

  // 1) Native Android APK: try bundled local asset directly first (instant, zero network, no duplicate cache)
  if (native) {
    try {
      const res = await fetch(primaryUrl);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !ct.includes('text/html')) {
        const buf = await res.arrayBuffer();
        onProgress?.(buf.byteLength, buf.byteLength);
        return buf;
      }
    } catch {
      // fall through to network/cache for non-bundled extra languages
    }
  }

  // 2) Open Cache Storage
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(cacheName);
      const cachedFull = (await cache.match(primaryUrl)) || (await cache.match(fallbackUrl));
      if (cachedFull && cachedFull.ok) {
        const buf = await cachedFull.arrayBuffer();
        onProgress?.(buf.byteLength, buf.byteLength);
        return buf;
      }
    } catch {
      cache = null;
    }
  }

  // 3) Check Cloudflare Static Assets CDN chunked manifest (ultra-fast HTTP/3 + per-chunk resume cache!)
  const manifest = await loadCdnManifest();
  const entry = manifest?.[group]?.[fileName];
  if (entry && entry.parts.length > 0) {
    const totalBytes = entry.totalBytes || expectedBytes;
    const partBuffers: Uint8Array[] = [];
    let completedBytes = 0;

    for (let i = 0; i < entry.parts.length; i++) {
      const partUrl = entry.parts[i];
      let buf: ArrayBuffer | null = null;

      if (cache) {
        try {
          const hit = await cache.match(partUrl);
          if (hit && hit.ok) {
            buf = await hit.arrayBuffer();
          }
        } catch {
          buf = null;
        }
      }

      if (!buf) {
        const estPart = Math.ceil(totalBytes / entry.parts.length);
        buf = await fetchSingleUrlWithStallRetry(
          partUrl,
          estPart,
          (loaded) => onProgress?.(Math.min(totalBytes, completedBytes + loaded), totalBytes),
          5
        );
        if (cache) {
          try {
            await cache.put(
              partUrl,
              new Response(buf.slice(0), {
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'Cross-Origin-Resource-Policy': 'cross-origin',
                },
              })
            );
          } catch {
            // ignore quota
          }
        }
      }

      const u8 = new Uint8Array(buf);
      partBuffers.push(u8);
      completedBytes += u8.byteLength;
      onProgress?.(Math.min(totalBytes, completedBytes), totalBytes);
    }

    if (partBuffers.length === 1) {
      return partBuffers[0].buffer as ArrayBuffer;
    }

    const combined = new Uint8Array(completedBytes);
    let offset = 0;
    for (const part of partBuffers) {
      combined.set(part, offset);
      offset += part.byteLength;
    }
    return combined.buffer;
  }

  // 4) Fallback for additional languages (Worker proxy -> GitHub Pages) with stall-safe retry
  let buf: ArrayBuffer;
  try {
    buf = await fetchSingleUrlWithStallRetry(primaryUrl, expectedBytes, onProgress, 4);
  } catch {
    buf = await fetchSingleUrlWithStallRetry(fallbackUrl, expectedBytes, onProgress, 3);
  }

  if (cache) {
    try {
      await cache.put(
        primaryUrl,
        new Response(buf.slice(0), {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Cross-Origin-Resource-Policy': 'cross-origin',
          },
        })
      );
    } catch {
      // ignore quota
    }
  }
  return buf;
}

export async function isFileCachedInStorage(
  cacheName: string,
  group: 'asr' | 'translate',
  fileName: string,
  primaryUrl: string
): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(cacheName);
    if (await cache.match(primaryUrl)) return true;
    const manifest = await loadCdnManifest();
    const entry = manifest?.[group]?.[fileName];
    if (entry && entry.parts.length > 0) {
      for (const p of entry.parts) {
        if (!(await cache.match(p))) return false;
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
