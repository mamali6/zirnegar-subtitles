export const TT_THREADS_SRC = `
let MEM, H = 0, ctl, runTask;
const mem = () => new Uint8Array(MEM.buffer);
function str(p) {
  if (!p) return "";
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}
const SPIN = 2000;
function parallel_for(n, task, ctx) {
  ctl[1] = n; ctl[4] = task; ctl[5] = ctx;
  Atomics.store(ctl, 2, 0);
  Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1);
  Atomics.notify(ctl, 0);
  for (;;) {
    const i = Atomics.add(ctl, 2, 1);
    if (i >= n) break;
    runTask(task, ctx, i);
  }
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) {
    if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
  }
}
async function instantiate(m, name) {
  if (m.mt && m.threads > 1 && self.crossOriginIsolated && typeof SharedArrayBuffer === "function") {
    const helpers = [];
    let src, timeout;
    try {
      MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64));
      const mod = new WebAssembly.Module(m.mt);
      const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, parallel_for } }).exports;
      runTask = ex[name + "_web_task"];
      if (!runTask) throw new Error("not a threaded build");
      const STACK = 1 << 20, alloc = ex[name + "_alloc"];
      src = URL.createObjectURL(new Blob([m.helper], { type: "text/javascript" }));
      await new Promise((resolve, reject) => {
        let up = 0;
        timeout = setTimeout(() => reject(new Error("helper startup timed out")), 10000);
        for (let k = 1; k < m.threads; k++) {
          const w = new Worker(src);
          helpers.push(w);
          w.onerror = w.onmessageerror = e => { e.preventDefault(); reject(e); };
          w.onmessage = () => { if (++up === m.threads - 1) resolve(); };
          w.postMessage({ mod, name, memory: MEM, ctl, top: alloc(STACK) + STACK, tls: alloc(ex.__tls_size.value), spin: SPIN });
        }
      });
      H = helpers.length;
      for (const w of helpers) w.onerror = w.onmessageerror = w.onmessage = null;
      return ex;
    } catch (err) {
      helpers.forEach(w => w.terminate());
      runTask = null;
      console.warn(name + ": falling back to 1 thread", err);
    } finally {
      clearTimeout(timeout);
      if (src) URL.revokeObjectURL(src);
    }
  }
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), {}).exports;
  MEM = ex.memory;
  return ex;
}
`;

export const TT_WORKER_SRC = `
let x = null, corePtr = 0, trPtr = 0, activePair = "";
const langBufs = {};
const inBufs = {};
const outBufs = {};

function put(b) {
  const p = x.tinytranslate_alloc(b.length);
  if (!p) throw new Error("WASM allocation failed (" + b.length + " bytes)");
  mem().set(b, p);
  return [p, b.length];
}
function free([p, n]) { x.tinytranslate_dealloc(p, n); }

function ensureCore(buf) {
  if (corePtr) return 0;
  const t = performance.now();
  const a = put(new Uint8Array(buf)), err = x.tinytranslate_alloc(256);
  mem()[err] = 0;
  const c = x.tinytranslate_core_load(a[0], a[1], err, 256);
  free(a);
  const e = c ? "" : str(err);
  x.tinytranslate_dealloc(err, 256);
  if (!c) throw new Error(e || "could not load core");
  corePtr = c;
  return performance.now() - t;
}

function ensurePair(src, tgt) {
  const key = src + "->" + tgt;
  if (activePair === key && trPtr) return 0;
  if (!corePtr) throw new Error("core not loaded");
  const sl = langBufs[src], ib = inBufs[src], tl = langBufs[tgt], ob = outBufs[tgt];
  if (!sl || !ib || !tl || !ob) throw new Error("language packs missing for " + key);
  const t = performance.now();
  if (trPtr) { x.tinytranslate_free(trPtr); trPtr = 0; activePair = ""; }
  const a = put(sl), b = put(ib), c = put(tl), d = put(ob), err = x.tinytranslate_alloc(256);
  mem()[err] = 0;
  const tr = x.tinytranslate_load(corePtr, a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1], err, 256);
  free(a); free(b); free(c); free(d);
  const e = tr ? "" : str(err);
  x.tinytranslate_dealloc(err, 256);
  if (!tr) throw new Error(e || "could not load " + key);
  if (H) x.tinytranslate_set_parallel_for(tr, x.tinytranslate_web_parallel_for(), 0, H + 1);
  trPtr = tr;
  activePair = key;
  return performance.now() - t;
}

onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      x = await instantiate(m, "tinytranslate");
      postMessage({ type: "ready", threads: H + 1 });
    } else if (m.type === "core") {
      const ms = ensureCore(m.buf);
      postMessage({ type: "core_loaded", ms });
    } else if (m.type === "pack") {
      if (m.kind === "lang") langBufs[m.lang] = new Uint8Array(m.buf);
      else if (m.kind === "in") inBufs[m.lang] = new Uint8Array(m.buf);
      else outBufs[m.lang] = new Uint8Array(m.buf);
      postMessage({ type: "pack_loaded", kind: m.kind, lang: m.lang });
    } else if (m.type === "translate") {
      const loadMs = ensurePair(m.src, m.tgt);
      const utf8 = new TextEncoder().encode(m.text);
      const inp = put(utf8);
      const t0 = performance.now();
      try {
        const s = x.tinytranslate_stream_new(trPtr, inp[0], inp[1], 1, 4, m.ctrl || 0);
        if (!s) throw new Error("could not start translation stream");
        let last = "", steps = 0, lastEmit = 0;
        try {
          for (;;) {
            const p = x.tinytranslate_stream_next(s);
            if (!p) break;
            const txt = str(p);
            const now = performance.now();
            steps++;
            if (txt !== last) {
              last = txt;
              if (steps === 1 || now - lastEmit >= 25) {
                lastEmit = now;
                postMessage({ type: "partial", id: m.id, text: last, steps, ms: now - t0 });
              }
            }
          }
        } finally {
          x.tinytranslate_stream_free(s);
        }
        postMessage({ type: "done", id: m.id, text: last, ms: performance.now() - t0, loadMs, steps });
      } finally {
        free(inp);
      }
    }
  } catch (err) {
    postMessage({ type: "error", id: m.id, text: String((err && err.stack) || err) });
  }
};
`;

export const TT_HELPER_SRC = `
onmessage = ev => {
  const w = ev.data;
  const e = new WebAssembly.Instance(w.mod, {
    env: { memory: w.memory, parallel_for: () => { throw new Error("nested parallel step"); } }
  }).exports;
  e.__stack_pointer.value = w.top;
  e.__wasm_init_tls(w.tls);
  postMessage("up");
  const ctl = w.ctl, runTask = e[w.name + "_web_task"];
  let seen = 0;
  for (;;) {
    for (let k = 0; Atomics.load(ctl, 0) === seen; k++) if (k > w.spin) Atomics.wait(ctl, 0, seen);
    seen = Atomics.load(ctl, 0);
    const n = ctl[1], task = ctl[4], ctx = ctl[5];
    for (;;) { const i = Atomics.add(ctl, 2, 1); if (i >= n) break; runTask(task, ctx, i); }
    Atomics.add(ctl, 3, 1);
    Atomics.notify(ctl, 3);
  }
};
`;
