import type { DownloadProgress, SubtitleCue } from '../types';
import { getTranslateLangLabel } from './languages';
import { type GlossaryEntry, maskWithGlossary } from './glossary';
import { TT_HELPER_SRC, TT_THREADS_SRC, TT_WORKER_SRC } from './workerSources';
import { fetchResilientModel, isFileCachedInStorage, isNativeCapacitor } from '../utils/resilientModelFetch';

export const TRANSLATE_CACHE_NAME = 'zirnegar-translate-models-v1';
const PRIMARY_BASE = '/translate-models/';
const FALLBACK_BASE = 'https://dkaraush.github.io/tinytranslate/models/';

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

class TinyTranslateEngine {
  private worker: Worker | null = null;
  private readyPromise: Promise<{ threads: number }> | null = null;
  private readyResolve: ((v: { threads: number }) => void) | null = null;
  private readyReject: ((e: Error) => void) | null = null;

  private loaded = {
    core: false,
    lang: new Set<string>(),
    in: new Set<string>(),
    out: new Set<string>(),
  };

  private waiters = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();
  private reqSeq = 0;
  private activeJob: {
    id: number;
    onPartial?: (text: string) => void;
    resolve: (res: { text: string; ms: number; steps: number }) => void;
    reject: (err: Error) => void;
  } | null = null;

  public threads = 1;
  public isReady = false;

  private async pickWasm(baseName: string): Promise<ArrayBuffer> {
    const getBin = async (path: string) => {
      const r = await fetch(path);
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.arrayBuffer();
    };
    try {
      const relaxed = await getBin(`/wasm-translate/${baseName}-relaxed.wasm`);
      if (WebAssembly.validate(relaxed)) return relaxed;
    } catch {
      // fallback
    }
    return getBin(`/wasm-translate/${baseName}.wasm`);
  }

  public init(): Promise<{ threads: number }> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    (async () => {
      try {
        const threads =
          self.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
            ? Math.min(4, navigator.hardwareConcurrency || 1)
            : 1;

        const [wasm, mt] = await Promise.all([
          this.pickWasm('tinytranslate'),
          threads > 1 ? this.pickWasm('tinytranslate-mt').catch(() => null) : Promise.resolve(null),
        ]);

        const src = URL.createObjectURL(new Blob([TT_THREADS_SRC, TT_WORKER_SRC], { type: 'text/javascript' }));
        const w = new Worker(src);
        const release = () => URL.revokeObjectURL(src);
        w.addEventListener('message', release, { once: true });
        w.addEventListener('error', release, { once: true });

        w.onmessage = (ev) => this.handleMessage(ev.data);
        w.onerror = (ev) => {
          this.readyReject?.(new Error(ev.message || 'خطا در Worker مترجم'));
        };

        this.worker = w;
        const transfers: Transferable[] = [wasm];
        if (mt) transfers.push(mt);
        w.postMessage({ type: 'init', wasm, mt, threads, helper: TT_HELPER_SRC }, transfers);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.readyReject?.(error);
        this.readyPromise = null;
      }
    })();

    return this.readyPromise;
  }

  private handleMessage(m: any) {
    if (m.type === 'ready') {
      this.isReady = true;
      this.threads = m.threads || 1;
      this.readyResolve?.({ threads: this.threads });
    } else if (m.type === 'core_loaded') {
      this.loaded.core = true;
      this.waiters.get('core')?.resolve();
      this.waiters.delete('core');
    } else if (m.type === 'pack_loaded') {
      const key = `${m.kind}:${m.lang}`;
      if (m.kind === 'lang') this.loaded.lang.add(m.lang);
      else if (m.kind === 'in') this.loaded.in.add(m.lang);
      else this.loaded.out.add(m.lang);
      this.waiters.get(key)?.resolve();
      this.waiters.delete(key);
    } else if (m.type === 'partial' && this.activeJob && m.id === this.activeJob.id) {
      this.activeJob.onPartial?.(m.text);
    } else if (m.type === 'done' && this.activeJob && m.id === this.activeJob.id) {
      const job = this.activeJob;
      this.activeJob = null;
      job.resolve({ text: m.text, ms: m.ms, steps: m.steps });
    } else if (m.type === 'error') {
      const err = new Error(m.text || 'خطا در ترجمه');
      if (this.activeJob && (!m.id || m.id === this.activeJob.id)) {
        const job = this.activeJob;
        this.activeJob = null;
        job.reject(err);
      }
      for (const [, w] of this.waiters) w.reject(err);
      this.waiters.clear();
    }
  }

  private async ensurePack(
    key: string,
    fileName: string,
    label: string,
    estBytes: number,
    send: (buf: ArrayBuffer) => void,
    onDownload?: (p: DownloadProgress) => void
  ): Promise<void> {
    if (key === 'core' && this.loaded.core) return;
    if (key.startsWith('lang:') && this.loaded.lang.has(key.slice(5))) return;
    if (key.startsWith('in:') && this.loaded.in.has(key.slice(3))) return;
    if (key.startsWith('out:') && this.loaded.out.has(key.slice(4))) return;

    const gzBuf = await fetchResilientModel({
      group: 'translate',
      fileName,
      primaryUrl: `${PRIMARY_BASE}${fileName}`,
      fallbackUrl: `${FALLBACK_BASE}${fileName}`,
      cacheName: TRANSLATE_CACHE_NAME,
      expectedBytes: estBytes,
      onProgress: (loaded, total) => {
        onDownload?.({ file: fileName, modelName: `مترجم: ${label}`, loaded, total, phase: 'downloading' });
      },
    });
    onDownload?.({
      file: fileName,
      modelName: `مترجم: ${label}`,
      loaded: gzBuf.byteLength,
      total: gzBuf.byteLength,
      phase: 'loading',
    });
    const raw = await gunzip(gzBuf);

    await new Promise<void>((resolve, reject) => {
      this.waiters.set(key, { resolve, reject });
      send(raw);
    });
  }

  public async ensurePair(src: string, tgt: string, onDownload?: (p: DownloadProgress) => void): Promise<void> {
    await this.init();
    const srcName = getTranslateLangLabel(src);
    const tgtName = getTranslateLangLabel(tgt);

    await this.ensurePack(
      'core',
      'core.ttpack.gz',
      'هسته مشترک',
      25_420_000,
      (buf) => this.worker!.postMessage({ type: 'core', buf }, [buf]),
      onDownload
    );
    await this.ensurePack(
      `lang:${src}`,
      `${src}.ttpack.gz`,
      `واژگان ${srcName}`,
      3_400_000,
      (buf) => this.worker!.postMessage({ type: 'pack', kind: 'lang', lang: src, buf }, [buf]),
      onDownload
    );
    await this.ensurePack(
      `in:${src}`,
      `${src}_in.ttpack.gz`,
      `رمزگذار ${srcName}`,
      7_050_000,
      (buf) => this.worker!.postMessage({ type: 'pack', kind: 'in', lang: src, buf }, [buf]),
      onDownload
    );
    await this.ensurePack(
      `lang:${tgt}`,
      `${tgt}.ttpack.gz`,
      `واژگان ${tgtName}`,
      3_400_000,
      (buf) => this.worker!.postMessage({ type: 'pack', kind: 'lang', lang: tgt, buf }, [buf]),
      onDownload
    );
    await this.ensurePack(
      `out:${tgt}`,
      `${tgt}_out.ttpack.gz`,
      `رمزگشای ${tgtName}`,
      7_450_000,
      (buf) => this.worker!.postMessage({ type: 'pack', kind: 'out', lang: tgt, buf }, [buf]),
      onDownload
    );
  }

  public translateLine(
    text: string,
    src: string,
    tgt: string,
    ctrl = 0
  ): Promise<{ text: string; ms: number; steps: number }> {
    const id = ++this.reqSeq;
    return new Promise((resolve, reject) => {
      this.activeJob = { id, resolve, reject };
      this.worker!.postMessage({ type: 'translate', id, src, tgt, text, ctrl });
    });
  }

  public async translateSubtitles(
    cues: SubtitleCue[],
    src: string,
    tgt: string,
    options?: {
      bilingual?: boolean;
      formality?: number;
      glossary?: GlossaryEntry[];
      signal?: AbortSignal;
      onDownload?: (p: DownloadProgress) => void;
      onProgress?: (done: number, total: number) => void;
    }
  ): Promise<SubtitleCue[]> {
    if (!cues.length || src === tgt) return cues;
    await this.ensurePair(src, tgt, options?.onDownload);

    const ctrl = options?.formality || 0;
    const glossary = options?.glossary || [];
    const out: SubtitleCue[] = [];
    for (let i = 0; i < cues.length; i++) {
      if (options?.signal?.aborted) {
        throw new Error('ترجمه زیرنویس لغو شد.');
      }
      const cue = cues[i];
      const sourceText = cue.text.replace(/\s+/g, ' ').trim();
      if (!sourceText) {
        out.push(cue);
        options?.onProgress?.(i + 1, cues.length);
        continue;
      }
      const { masked, restore } = maskWithGlossary(sourceText, glossary);
      const res = await this.translateLine(masked, src, tgt, ctrl);
      const translated = restore(res.text.trim()) || sourceText;
      if (options?.bilingual) {
        out.push({
          ...cue,
          text: translated,
          secondaryText: sourceText,
        });
      } else {
        out.push({
          ...cue,
          text: translated,
          secondaryText: undefined,
        });
      }
      options?.onProgress?.(i + 1, cues.length);
    }
    return out;
  }

  public async prepareOfflineEnFa(onDownload?: (p: DownloadProgress) => void): Promise<void> {
    await this.ensurePair('en', 'fa', onDownload);
    await this.ensurePair('fa', 'en', onDownload);
  }

  public async isEnFaCached(): Promise<boolean> {
    if (isNativeCapacitor()) {
      try {
        const head = await fetch(`${PRIMARY_BASE}core.ttpack.gz`, { method: 'HEAD' });
        const ct = head.headers.get('content-type') || '';
        if (head.ok && !ct.includes('text/html')) return true;
      } catch {
        // ignore
      }
    }
    const [coreOk, enInOk, faOutOk] = await Promise.all([
      isFileCachedInStorage(TRANSLATE_CACHE_NAME, 'translate', 'core.ttpack.gz', `${PRIMARY_BASE}core.ttpack.gz`),
      isFileCachedInStorage(TRANSLATE_CACHE_NAME, 'translate', 'en_in.ttpack.gz', `${PRIMARY_BASE}en_in.ttpack.gz`),
      isFileCachedInStorage(TRANSLATE_CACHE_NAME, 'translate', 'fa_out.ttpack.gz', `${PRIMARY_BASE}fa_out.ttpack.gz`),
    ]);
    return coreOk && enInOk && faOutOk;
  }

  public async clearCache(): Promise<void> {
    if (typeof caches !== 'undefined') {
      await caches.delete(TRANSLATE_CACHE_NAME);
    }
  }
}

export const tinyTranslateEngine = new TinyTranslateEngine();
