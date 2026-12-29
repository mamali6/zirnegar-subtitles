import type { DownloadProgress, TranscriptWord } from '../types';
import { MODEL_BASE_URL, MODEL_BY_LANG, MODEL_CACHE_NAME, MODEL_FALLBACK_BASE_URL, MODELS, resolveModelCode } from './models';
import { HELPER_SRC, LID_SRC, THREADS_SRC, WORKER_SRC } from './workerSources';

export function wordsToText(words: TranscriptWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text;
      continue;
    }
    const prev = i > 0 ? words[i - 1] : null;
    const prevWasBreak = !prev || prev.text === '\n' || prev.text === '\n\n';
    out += (!prevWasBreak && !w.join ? ' ' : '') + w.text;
  }
  return out.trim();
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function isNativeCapacitor(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );
}

async function fetchWithCache(
  fileName: string,
  expectedBytes: number,
  onProgress?: (loaded: number, total: number) => void
): Promise<ArrayBuffer> {
  const primaryUrl = `${MODEL_BASE_URL}${fileName}`;
  const fallbackUrl = `${MODEL_FALLBACK_BASE_URL}${fileName}`;
  const native = isNativeCapacitor();
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(MODEL_CACHE_NAME);
      const cached = (await cache.match(primaryUrl)) || (await cache.match(fallbackUrl));
      if (cached && cached.ok) {
        const buf = await cached.arrayBuffer();
        onProgress?.(buf.byteLength, buf.byteLength);
        return buf;
      }
    } catch {
      cache = null;
    }
  }

  let res: Response;
  let servedLocally = false;
  try {
    res = await fetch(primaryUrl, { mode: 'cors' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || ct.includes('text/html')) {
      res = await fetch(fallbackUrl, { mode: 'cors' });
    } else if (native) {
      servedLocally = true;
    }
  } catch {
    res = await fetch(fallbackUrl, { mode: 'cors' });
  }
  if (!res.ok) throw new Error(`خطا در دانلود ${fileName} (${res.status})`);

  const total = Number(res.headers.get('content-length')) || expectedBytes;
  if (!res.body) {
    const buf = await res.arrayBuffer();
    onProgress?.(buf.byteLength, total);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  onProgress?.(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(got, total);
  }
  const buf = await new Blob(chunks).arrayBuffer();
  if (cache && !servedLocally) {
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

function speechOnly(a: Float32Array): Float32Array {
  const hop = 480;
  const nf = Math.floor(a.length / hop);
  if (!nf) return a.subarray(0, 0);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += a[i] * a[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const sorted = [...db].sort((x, y) => x - y);
  const floor = sorted[Math.floor(nf * 0.1)];
  const thr = Math.max(floor + 12, -55);
  const pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) {
    if (db[f] > thr) {
      for (let g = Math.max(0, f - pad); g <= Math.min(nf - 1, f + pad); g++) keep[g] = 1;
    }
  }
  let count = 0;
  for (let f = 0; f < nf; f++) if (keep[f]) count++;
  const out = new Float32Array(count * hop);
  let o = 0;
  for (let f = 0; f < nf; f++) {
    if (keep[f]) {
      out.set(a.subarray(f * hop, (f + 1) * hop), o);
      o += hop;
    }
  }
  return out;
}

export interface FileTranscriptionResult {
  text: string;
  words: TranscriptWord[];
  durationSec: number;
  rtf: number;
  language: string;
}

class TinyASREngine {
  private worker: Worker | null = null;
  private lidWorker: Worker | null = null;
  private lidLangs: string[] | null = null;
  private lidSeq = 0;
  private lidWait = new Map<number, (probs: Float32Array | null) => void>();

  private readyPromise: Promise<{ threads: number }> | null = null;
  private readyResolve: ((v: { threads: number }) => void) | null = null;
  private readyReject: ((e: Error) => void) | null = null;

  private loadedModels = new Set<string>();
  private loadingModels = new Map<string, { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void }>();

  private jobSeq = 0;
  private activeFileJob: {
    id: number;
    words: TranscriptWord[];
    onProgress?: (p: number, partialText: string) => void;
    resolve: (res: { words: TranscriptWord[]; rtf: number; lang: string }) => void;
    reject: (err: Error) => void;
  } | null = null;

  public threads = 1;
  public isReady = false;

  private createInlineWorker(code: string): Worker {
    const src = URL.createObjectURL(new Blob([THREADS_SRC, code], { type: 'text/javascript' }));
    const w = new Worker(src);
    const release = () => URL.revokeObjectURL(src);
    w.addEventListener('message', release, { once: true });
    w.addEventListener('error', release, { once: true });
    return w;
  }

  private async pickWasm(baseName: string): Promise<ArrayBuffer> {
    const getBin = async (path: string) => {
      const r = await fetch(path);
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.arrayBuffer();
    };
    try {
      const relaxed = await getBin(`/wasm/${baseName}-relaxed.wasm`);
      if (WebAssembly.validate(relaxed)) return relaxed;
    } catch {
      // fallback
    }
    return getBin(`/wasm/${baseName}.wasm`);
  }

  public init(onStatus?: (msg: string) => void): Promise<{ threads: number }> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    (async () => {
      try {
        onStatus?.('در حال بارگذاری موتور تشخیص گفتار WebAssembly...');
        const threads =
          self.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
            ? Math.min(4, navigator.hardwareConcurrency || 1)
            : 1;

        const [wasm, vadGz, paraGz, mt] = await Promise.all([
          this.pickWasm('tinyasr'),
          fetchWithCache('silero_vad.onnx.gz', 1_940_000),
          fetchWithCache('tinypar.tpar.gz', 715_000).catch(() => null),
          threads > 1 ? this.pickWasm('tinyasr-mt').catch(() => null) : Promise.resolve(null),
        ]);

        const [vad, para] = await Promise.all([gunzip(vadGz), paraGz ? gunzip(paraGz) : Promise.resolve(null)]);

        this.bootLid(wasm.slice(0), mt ? mt.slice(0) : null, threads).catch(() => {});

        this.worker = this.createInlineWorker(WORKER_SRC);
        this.worker.onmessage = (ev) => this.handleWorkerMessage(ev.data);
        this.worker.onerror = (ev) => {
          this.readyReject?.(new Error(ev.message || 'خطای داخلی WebAssembly'));
        };

        const transfers: Transferable[] = [wasm, vad];
        if (para) transfers.push(para);
        if (mt) transfers.push(mt);
        this.worker.postMessage({ type: 'init', wasm, vad, para, mt, threads, helper: HELPER_SRC }, transfers);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.readyReject?.(error);
        this.readyPromise = null;
      }
    })();

    return this.readyPromise;
  }

  private async bootLid(wasm: ArrayBuffer, mt: ArrayBuffer | null, threads: number): Promise<void> {
    const lidGz = await fetchWithCache('tinylid.bin.gz', 3_880_000);
    const model = await gunzip(lidGz);
    this.lidWorker = this.createInlineWorker(LID_SRC);
    this.lidWorker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'ready') {
        this.lidLangs = m.langs;
      } else if (m.type === 'probs') {
        const fn = this.lidWait.get(m.id);
        this.lidWait.delete(m.id);
        fn?.(m.probs);
      } else if (m.type === 'error' && m.id) {
        const fn = this.lidWait.get(m.id);
        this.lidWait.delete(m.id);
        fn?.(null);
      }
    };
    const transfers: Transferable[] = [wasm, model];
    if (mt) transfers.push(mt);
    this.lidWorker.postMessage({ type: 'init', wasm, model, mt, threads, helper: HELPER_SRC }, transfers);
  }

  private handleWorkerMessage(m: any) {
    if (m.type === 'ready') {
      this.isReady = true;
      this.threads = m.threads || 1;
      this.readyResolve?.({ threads: this.threads });
    } else if (m.type === 'loaded') {
      this.loadedModels.add(m.file);
      const pending = this.loadingModels.get(m.file);
      this.loadingModels.delete(m.file);
      pending?.resolve();
    } else if (m.type === 'file_commit' && this.activeFileJob && m.jobId === this.activeFileJob.id) {
      this.activeFileJob.words.push(...m.words);
    } else if (m.type === 'file_progress' && this.activeFileJob && m.jobId === this.activeFileJob.id) {
      this.activeFileJob.onProgress?.(m.done, wordsToText(this.activeFileJob.words));
    } else if (m.type === 'file_done' && this.activeFileJob && m.jobId === this.activeFileJob.id) {
      const job = this.activeFileJob;
      this.activeFileJob = null;
      job.resolve({ words: job.words, rtf: m.rtf, lang: m.lang });
    } else if (m.type === 'error') {
      const err = new Error(m.text || 'خطا در پردازش صوت');
      if (this.activeFileJob && (!m.jobId || m.jobId === this.activeFileJob.id)) {
        const job = this.activeFileJob;
        this.activeFileJob = null;
        job.reject(err);
      } else {
        for (const [, p] of this.loadingModels) p.reject(err);
        this.loadingModels.clear();
      }
    }
  }

  public async ensureModel(file: string, onProgress?: (p: DownloadProgress) => void): Promise<void> {
    await this.init();
    if (this.loadedModels.has(file)) return;
    const existing = this.loadingModels.get(file);
    if (existing) return existing.promise;

    const spec = MODELS.find((m) => m.file === file);
    const modelName = spec ? spec.nameFa : file;
    const expectedBytes = (spec?.mb || 35) * 1e6;

    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.loadingModels.set(file, { promise, resolve, reject });

    try {
      const gzBuf = await fetchWithCache(`${file}.gz`, expectedBytes, (loaded, total) => {
        onProgress?.({ file, modelName, loaded, total, phase: 'downloading' });
      });
      onProgress?.({ file, modelName, loaded: gzBuf.byteLength, total: gzBuf.byteLength, phase: 'loading' });
      const rawBuf = await gunzip(gzBuf);
      this.worker!.postMessage({ type: 'model', file, buf: rawBuf }, [rawBuf]);
    } catch (err) {
      this.loadingModels.delete(file);
      const error = err instanceof Error ? err : new Error(String(err));
      reject(error);
      throw error;
    }

    return promise;
  }

  public async detectLanguage(pcm16k: Float32Array): Promise<{ lang: string; prob: number } | null> {
    if (!this.lidWorker || !this.lidLangs) return null;
    const sp = speechOnly(pcm16k);
    if (sp.length < 8000) return null;
    const slice = sp.slice(0, Math.min(sp.length, 30 * 16000));
    const id = ++this.lidSeq;
    const probs = await new Promise<Float32Array | null>((resolve) => {
      this.lidWait.set(id, resolve);
      this.lidWorker!.postMessage({ type: 'predict', id, x: slice }, [slice.buffer]);
    });
    if (!probs) return null;
    let bestIdx = 0;
    for (let i = 1; i < probs.length; i++) {
      if (probs[i] > probs[bestIdx]) bestIdx = i;
    }
    const lang = this.lidLangs[bestIdx];
    const prob = probs[bestIdx];
    if (!lang || lang === 'other' || !(lang in MODEL_BY_LANG)) return null;
    return { lang, prob };
  }

  public async decodeAudioTo16k(file: Blob): Promise<{ pcm: Float32Array; durationSec: number }> {
    const tmp = new AudioContext();
    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await tmp.decodeAudioData(arrayBuf);
      const targetLen = Math.max(1, Math.ceil(decoded.duration * 16000));
      const off = new OfflineAudioContext(1, targetLen, 16000);
      const src = off.createBufferSource();
      src.buffer = decoded;
      src.connect(off.destination);
      src.start();
      const rendered = await off.startRendering();
      const pcm = rendered.getChannelData(0).slice();
      return { pcm, durationSec: decoded.duration };
    } finally {
      await tmp.close().catch(() => {});
    }
  }

  public async transcribeFile(
    file: File,
    langSetting: string,
    callbacks?: {
      onStage?: (msg: string) => void;
      onDownload?: (p: DownloadProgress) => void;
      onProgress?: (ratio: number, partialText: string) => void;
    }
  ): Promise<FileTranscriptionResult> {
    await this.init(callbacks?.onStage);

    callbacks?.onStage?.(`در حال استخراج صدای ${file.name}...`);
    const { pcm, durationSec } = await this.decodeAudioTo16k(file);

    let chosenLang = langSetting === 'auto' ? 'en' : langSetting;
    if (langSetting === 'auto') {
      callbacks?.onStage?.('در حال تشخیص خودکار زبان ویدیو...');
      const detected = await this.detectLanguage(pcm);
      if (detected && detected.prob >= 0.32) {
        chosenLang = detected.lang;
      }
    }

    const modelFile = MODEL_BY_LANG[chosenLang] || 'fa.tzf';
    const modelCode = resolveModelCode(modelFile, chosenLang);

    await this.ensureModel(modelFile, callbacks?.onDownload);

    callbacks?.onStage?.('در حال استخراج دقیق جملات و زمان‌بندی کلمه‌به‌کلمه...');
    const jobId = ++this.jobSeq;
    const result = await new Promise<{ words: TranscriptWord[]; rtf: number; lang: string }>((resolve, reject) => {
      this.activeFileJob = {
        id: jobId,
        words: [],
        onProgress: callbacks?.onProgress,
        resolve,
        reject,
      };
      this.worker!.postMessage({ type: 'file', jobId, file: modelFile, lang: modelCode, x: pcm }, [pcm.buffer]);
    });

    return {
      text: wordsToText(result.words),
      words: result.words,
      durationSec,
      rtf: result.rtf,
      language: result.lang || modelCode,
    };
  }

  public async getCachedModels(): Promise<string[]> {
    const found = new Set<string>();
    if (isNativeCapacitor()) {
      for (const bundled of ['fa.tzf', 'en-ru-uk.tzf']) {
        try {
          const head = await fetch(`${MODEL_BASE_URL}${bundled}.gz`, { method: 'HEAD' });
          const ct = head.headers.get('content-type') || '';
          if (head.ok && !ct.includes('text/html')) found.add(bundled);
        } catch {
          // ignore
        }
      }
    }
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(MODEL_CACHE_NAME);
        const keys = await cache.keys();
        for (const req of keys) {
          const name = req.url.split('/').pop() || '';
          if (name.endsWith('.tzf.gz')) found.add(name.replace(/\.gz$/, ''));
        }
      } catch {
        // ignore
      }
    }
    return [...found];
  }

  public async clearModelCache(): Promise<void> {
    if (typeof caches !== 'undefined') {
      await caches.delete(MODEL_CACHE_NAME);
    }
  }
}

export const tinyASREngine = new TinyASREngine();
