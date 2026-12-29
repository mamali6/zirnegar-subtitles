// Downloads core TinyASR (EN+FA+VAD+LID+Para) and TinyTranslate (EN<->FA) models
// into public/cdn-models/ and splits files > 12 MB into ~9 MB chunks for fast, reliable
// Cloudflare Workers Static Assets CDN delivery (max 25 MiB per asset).

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'public', 'cdn-models');
const CHUNK_SIZE = 9 * 1024 * 1024; // 9 MiB per chunk (fast & resilient on mobile networks)

const FILES = [
  { group: 'asr', name: 'silero_vad.onnx.gz', url: 'https://dkaraush.github.io/tinyasr/models/silero_vad.onnx.gz' },
  { group: 'asr', name: 'tinypar.tpar.gz', url: 'https://dkaraush.github.io/tinyasr/models/tinypar.tpar.gz' },
  { group: 'asr', name: 'tinylid.bin.gz', url: 'https://dkaraush.github.io/tinyasr/models/tinylid.bin.gz' },
  { group: 'asr', name: 'fa.tzf.gz', url: 'https://dkaraush.github.io/tinyasr/models/fa.tzf.gz' },
  { group: 'asr', name: 'en-ru-uk.tzf.gz', url: 'https://dkaraush.github.io/tinyasr/models/en-ru-uk.tzf.gz' },
  { group: 'translate', name: 'core.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/core.ttpack.gz' },
  { group: 'translate', name: 'fa.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/fa.ttpack.gz' },
  { group: 'translate', name: 'fa_in.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/fa_in.ttpack.gz' },
  { group: 'translate', name: 'fa_out.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/fa_out.ttpack.gz' },
  { group: 'translate', name: 'en.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/en.ttpack.gz' },
  { group: 'translate', name: 'en_in.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/en_in.ttpack.gz' },
  { group: 'translate', name: 'en_out.ttpack.gz', url: 'https://dkaraush.github.io/tinytranslate/models/en_out.ttpack.gz' },
];

fs.mkdirSync(path.join(ROOT, 'asr'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'translate'), { recursive: true });

async function fetchBuf(url, tries = 4) {
  let err;
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      err = e;
      console.warn(`Retry ${i}/${tries} for ${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 1000 * i));
    }
  }
  throw err;
}

const manifest = { asr: {}, translate: {} };

for (const item of FILES) {
  const dir = path.join(ROOT, item.group);
  console.log(`Downloading ${item.group}/${item.name}...`);
  const buf = await fetchBuf(item.url);
  const totalBytes = buf.length;

  if (totalBytes <= 12 * 1024 * 1024) {
    const outPath = path.join(dir, item.name);
    fs.writeFileSync(outPath, buf);
    manifest[item.group][item.name] = {
      totalBytes,
      parts: [`/cdn-models/${item.group}/${item.name}`],
    };
    console.log(`  Saved single asset (${(totalBytes / 1e6).toFixed(2)} MB)`);
  } else {
    const parts = [];
    let partIdx = 0;
    for (let offset = 0; offset < totalBytes; offset += CHUNK_SIZE) {
      const slice = buf.subarray(offset, Math.min(totalBytes, offset + CHUNK_SIZE));
      const partName = `${item.name}.p${partIdx}`;
      fs.writeFileSync(path.join(dir, partName), slice);
      parts.push(`/cdn-models/${item.group}/${partName}`);
      partIdx++;
    }
    manifest[item.group][item.name] = { totalBytes, parts };
    console.log(`  Split into ${parts.length} chunks (${(totalBytes / 1e6).toFixed(2)} MB total)`);
  }
}

fs.writeFileSync(path.join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Done! Manifest written to public/cdn-models/manifest.json');
