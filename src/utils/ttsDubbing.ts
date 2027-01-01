import { Capacitor } from '@capacitor/core';
import type { SubtitleCue } from '../types';
import { getAndroidBridge } from './fileDownload';
import { isNativeCapacitor } from './resilientModelFetch';

interface NativeTtsEvent {
  type: 'progress' | 'done' | 'error';
  jobId: string;
  done?: number;
  total?: number;
  dirPath?: string;
  items?: Array<{ id: number; start: number; end: number; filePath: string; sizeBytes: number }>;
  message?: string;
}

export function isNativeTtsAvailable(): boolean {
  return isNativeCapacitor() && Boolean(getAndroidBridge()?.hasNativeTts?.());
}

export function speakCuePreviewWeb(text: string, langCode = 'fa'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text.trim());
    utt.lang = langCode === 'fa' ? 'fa-IR' : langCode === 'en' ? 'en-US' : langCode;
    utt.rate = 1.05;
    window.speechSynthesis.speak(utt);
  } catch {
    // ignore
  }
}

function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function readWavArrayBuffer(filePath: string, expectedSize: number): Promise<ArrayBuffer> {
  try {
    const res = await fetch(Capacitor.convertFileSrc(filePath));
    if (res.ok) {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > 44) return ab;
    }
  } catch {
    // fallback to bridge chunks
  }
  const bridge = getAndroidBridge();
  if (!bridge?.readDownloadedFileChunk) throw new Error('Cannot read TTS audio file');
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const CHUNK = 512 * 1024;
  let off = 0;
  while (off < expectedSize || expectedSize <= 0) {
    const b64 = bridge.readDownloadedFileChunk(filePath, off, CHUNK);
    if (!b64) break;
    const u8 = base64ToUint8(b64);
    parts.push(u8);
    off += u8.byteLength;
    if (u8.byteLength < CHUNK) break;
  }
  return await new Blob(parts, { type: 'audio/wav' }).arrayBuffer();
}

/**
 * Synthesizes offline Android TTS audio for all visible cues and aligns them onto a single AudioBuffer
 * matching the exact subtitle timeline (auto-accelerating slightly up to 1.28x if a line runs long so cues never collide!).
 */
export async function buildOfflineTtsDubBuffer(
  cues: SubtitleCue[],
  langCode: string,
  totalDurationSec: number,
  sampleRate = 48000,
  speechRate = 1.05,
  onProgress?: (done: number, total: number) => void
): Promise<AudioBuffer> {
  const bridge = getAndroidBridge();
  if (!isNativeTtsAvailable() || !bridge?.synthesizeTtsCues) {
    throw new Error('دوبله آفلاین داخل MP4 مخصوص نسخه اندروید زیرنگار است (روی وب از پیش‌نمایش صوتی استفاده کنید).');
  }

  const activeCues = cues
    .filter((c) => !c.hidden && !c.cutFromVideo && c.text.trim())
    .map((c) => ({ id: c.id, start: c.start, end: c.end, text: c.text.replace(/\n+/g, ' ').trim() }));

  if (!activeCues.length) {
    throw new Error('خط زیرنویسی برای دوبله وجود ندارد.');
  }

  const langTag = langCode === 'fa' ? 'fa-IR' : langCode === 'en' ? 'en-US' : langCode;
  const jobId = bridge.synthesizeTtsCues(JSON.stringify(activeCues), langTag, speechRate);

  const result = await new Promise<NativeTtsEvent>((resolve, reject) => {
    const onEv = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeTtsEvent>).detail;
      if (!detail || detail.jobId !== jobId) return;
      if (detail.type === 'progress') {
        onProgress?.(detail.done || 0, detail.total || activeCues.length);
        return;
      }
      window.removeEventListener('zirnegar-tts-event', onEv);
      if (detail.type === 'error') {
        reject(new Error(detail.message || 'خطا در ساخت صدای دوبله TTS'));
      } else {
        resolve(detail);
      }
    };
    window.addEventListener('zirnegar-tts-event', onEv);
  });

  const items = result.items || [];
  if (!items.length) {
    throw new Error('هیچ فایل صوتی دوبله تولید نشد. مطمئن شوید بسته زبان TTS روی گوشی نصب است.');
  }

  const ac = new AudioContext();
  const decodedList: Array<{ start: number; end: number; buf: AudioBuffer }> = [];
  try {
    for (const item of items) {
      try {
        const ab = await readWavArrayBuffer(item.filePath, item.sizeBytes);
        const buf = await ac.decodeAudioData(ab);
        decodedList.push({ start: item.start, end: item.end, buf });
      } catch {
        // skip single failed cue
      }
    }
  } finally {
    await ac.close().catch(() => {});
    if (items[0]?.filePath) {
      bridge.deleteDownloadedFile?.(items[0].filePath);
    }
  }

  const totalFrames = Math.max(1, Math.ceil(Math.max(1, totalDurationSec) * sampleRate));
  const off = new OfflineAudioContext(2, totalFrames, sampleRate);

  for (let i = 0; i < decodedList.length; i++) {
    const item = decodedList[i];
    const nextStart = decodedList[i + 1]?.start ?? totalDurationSec;
    const availSec = Math.max(0.4, Math.min(nextStart - item.start - 0.05, Math.max(item.end - item.start, 0.8) + 0.35));
    const rate = item.buf.duration > availSec ? Math.min(1.28, item.buf.duration / availSec) : 1.0;

    const src = off.createBufferSource();
    src.buffer = item.buf;
    src.playbackRate.value = rate;
    src.connect(off.destination);
    src.start(Math.max(0, item.start));
  }

  return await off.startRendering();
}
