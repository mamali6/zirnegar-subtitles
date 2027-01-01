// 100% Offline Procedural Caption SFX Synthesizer + Offline Voice Denoise & Enhance DSP
// Zero external MP3 files required — works offline in live preview AND mixes directly into Hardsub MP4 audio!

export type CaptionSfxId = 'none' | 'pop' | 'click' | 'bubble' | 'type' | 'swoosh' | 'chime';

export const CAPTION_SFX_OPTIONS: Array<{ id: CaptionSfxId; label: string }> = [
  { id: 'none', label: 'بدون افکت صوتی' },
  { id: 'pop', label: 'پاپ نرم (Pop)' },
  { id: 'bubble', label: 'حباب (Bubble)' },
  { id: 'click', label: 'کلیک تمیز (Click)' },
  { id: 'type', label: 'تایپ کلید (Type)' },
  { id: 'swoosh', label: 'سوییش هوا (Swoosh)' },
  { id: 'chime', label: 'زنگ ملایم (Chime)' },
];

/**
 * Generates a short mono PCM Float32Array for a procedural sound effect at sampleRate.
 */
export function synthesizeSfxPcm(id: CaptionSfxId, sampleRate: number, volume = 0.35): Float32Array {
  if (id === 'none') return new Float32Array(0);

  const dur = id === 'chime' ? 0.24 : id === 'swoosh' ? 0.16 : id === 'bubble' ? 0.11 : 0.08;
  const len = Math.max(1, Math.floor(sampleRate * dur));
  const out = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const p = i / len;
    let sample = 0;

    if (id === 'pop') {
      const freq = 220 + 460 * Math.exp(-t * 42);
      const env = Math.sin(Math.min(1, p * 6) * (Math.PI / 2)) * Math.exp(-t * 45);
      sample = Math.sin(2 * Math.PI * freq * t) * env;
    } else if (id === 'bubble') {
      const freq = 280 + 520 * p;
      const env = Math.sin(Math.PI * p) * Math.exp(-p * 1.4);
      sample = Math.sin(2 * Math.PI * freq * t) * env;
    } else if (id === 'click') {
      const env = Math.exp(-t * 140);
      sample = (Math.sin(2 * Math.PI * 1600 * t) * 0.6 + (Math.random() * 2 - 1) * 0.4) * env;
    } else if (id === 'type') {
      const env = Math.exp(-t * 110);
      sample = (Math.sin(2 * Math.PI * 950 * t) * 0.45 + (Math.random() * 2 - 1) * 0.55) * env;
    } else if (id === 'swoosh') {
      const env = Math.sin(Math.PI * p) * 0.7;
      const noise = Math.random() * 2 - 1;
      // Simple 1-pole low-pass sweep feel
      const mod = Math.sin(2 * Math.PI * (240 + 480 * p) * t) * 0.25;
      sample = (noise * 0.45 + mod) * env;
    } else if (id === 'chime') {
      const env = Math.exp(-t * 14);
      sample = (Math.sin(2 * Math.PI * 880 * t) * 0.65 + Math.sin(2 * Math.PI * 1320 * t) * 0.35) * env;
    }

    out[i] = Math.max(-1, Math.min(1, sample * volume));
  }
  return out;
}

let previewAudioCtx: AudioContext | null = null;

/**
 * Plays a quick live preview of a caption SFX when triggered or previewed.
 */
export function playCaptionSfxPreview(id: CaptionSfxId, volume = 0.35): void {
  if (id === 'none' || typeof AudioContext === 'undefined') return;
  try {
    if (!previewAudioCtx) previewAudioCtx = new AudioContext();
    if (previewAudioCtx.state === 'suspended') previewAudioCtx.resume().catch(() => {});
    const sr = previewAudioCtx.sampleRate;
    const pcm = synthesizeSfxPcm(id, sr, volume);
    if (!pcm.length) return;
    const buf = previewAudioCtx.createBuffer(1, pcm.length, sr);
    buf.getChannelData(0).set(pcm);
    const src = previewAudioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(previewAudioCtx.destination);
    src.start();
  } catch {
    // ignore autoplay restriction
  }
}

/**
 * Offline Voice Denoise & Enhance + Caption SFX Mixing on an AudioBuffer!
 * Applies:
 * 1) High-pass 85 Hz (removes AC hum / wind rumble)
 * 2) Low-pass 7.8 kHz (removes static hiss)
 * 3) Voice Presence EQ (+3.5 dB @ 2.8 kHz)
 * 4) DynamicsCompressor (evens out voice loudness)
 * 5) Soft Noise Gate on quiet frames (suppresses background noise between sentences)
 * 6) Optional Caption SFX mixed cleanly at each cue start time!
 */
export async function processAudioWithDenoiseAndSfx(
  input: AudioBuffer,
  options: {
    denoise: boolean;
    sfx: CaptionSfxId;
    sfxVolume: number;
    cueStartTimesSec: number[];
    trimStartSec: number;
    trimEndSec: number;
    targetSampleRate?: number;
    targetChannels?: number;
    bgMusicBuffer?: AudioBuffer | null;
    bgMusicVolume?: number;
    playbackRate?: number;
    appendSilenceSec?: number;
  }
): Promise<AudioBuffer> {
  const sr = options.targetSampleRate || input.sampleRate || 48000;
  const chCount = options.targetChannels || Math.min(2, Math.max(1, input.numberOfChannels));
  const rate = Math.max(0.5, Math.min(2.0, options.playbackRate || 1));
  const clipStart = Math.max(0, Math.min(input.duration, options.trimStartSec));
  const clipEnd = Math.max(clipStart + 0.05, Math.min(input.duration, options.trimEndSec));
  const clipDur = Math.max(0.05, clipEnd - clipStart);
  const scaledDur = clipDur / rate;
  const extraSilence = Math.max(0, options.appendSilenceSec || 0);
  const totalOutDur = scaledDur + extraSilence;
  const length = Math.max(1, Math.ceil(totalOutDur * sr));

  const off = new OfflineAudioContext(chCount, length, sr);

  const srcNode = off.createBufferSource();
  srcNode.buffer = input;
  srcNode.playbackRate.value = rate;

  if (options.denoise) {
    const hpf = off.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 90;
    hpf.Q.value = 0.7;

    const lpf = off.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 7600;
    lpf.Q.value = 0.7;

    const eq = off.createBiquadFilter();
    eq.type = 'peaking';
    eq.frequency.value = 2800;
    eq.Q.value = 1.1;
    eq.gain.value = 3.5;

    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.006;
    comp.release.value = 0.14;

    srcNode.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(eq);
    eq.connect(comp);
    comp.connect(off.destination);
  } else {
    srcNode.connect(off.destination);
  }

  srcNode.start(0, clipStart, clipDur);
  const rendered = await off.startRendering();

  // Soft adaptive noise gate on quiet sections when denoise is enabled
  if (options.denoise) {
    const frameLen = Math.max(1, Math.floor(sr * 0.025)); // 25ms frames
    const nf = Math.floor(length / frameLen);
    if (nf > 4) {
      const ch0 = rendered.getChannelData(0);
      const rmsArr = new Float32Array(nf);
      for (let f = 0; f < nf; f++) {
        let e = 0;
        const base = f * frameLen;
        for (let i = 0; i < frameLen; i++) {
          const v = ch0[base + i];
          e += v * v;
        }
        rmsArr[f] = Math.sqrt(e / frameLen);
      }
      const sorted = [...rmsArr].sort((a, b) => a - b);
      const noiseFloor = sorted[Math.floor(nf * 0.15)] || 0.005;
      const gateThr = Math.max(0.012, noiseFloor * 2.2);

      let smoothGain = 1;
      for (let f = 0; f < nf; f++) {
        const targetGain = rmsArr[f] < gateThr ? 0.18 : 1.0;
        const base = f * frameLen;
        for (let i = 0; i < frameLen; i++) {
          smoothGain += (targetGain - smoothGain) * 0.015;
          for (let ch = 0; ch < chCount; ch++) {
            rendered.getChannelData(ch)[base + i] *= smoothGain;
          }
        }
      }
    }
  }

  // Mix Caption SFX cleanly at each cue entrance inside the trimmed window
  if (options.sfx !== 'none' && options.cueStartTimesSec.length > 0) {
    const sfxPcm = synthesizeSfxPcm(options.sfx, sr, options.sfxVolume);
    if (sfxPcm.length > 0) {
      for (const cueSec of options.cueStartTimesSec) {
        if (cueSec < options.trimStartSec - 0.05 || cueSec > options.trimEndSec) continue;
        const offsetSample = Math.max(0, Math.floor(((cueSec - options.trimStartSec) / rate) * sr));
        for (let i = 0; i < sfxPcm.length && offsetSample + i < length; i++) {
          for (let ch = 0; ch < chCount; ch++) {
            const d = rendered.getChannelData(ch);
            d[offsetSample + i] = Math.max(-1, Math.min(1, d[offsetSample + i] + sfxPcm[i]));
          }
        }
      }
    }
  }

  // Mix optional offline Background Music (looped + gentle fade-in/out under voice)
  if (options.bgMusicBuffer && options.bgMusicBuffer.length > 0) {
    const bgVol = Math.max(0.02, Math.min(0.85, options.bgMusicVolume ?? 0.18));
    const bgBuf = options.bgMusicBuffer;
    const bgRatio = bgBuf.sampleRate / sr;
    const fadeSamples = Math.min(Math.floor(sr * 1.2), Math.floor(length / 4));
    for (let ch = 0; ch < chCount; ch++) {
      const dst = rendered.getChannelData(ch);
      const src = bgBuf.getChannelData(Math.min(ch, bgBuf.numberOfChannels - 1));
      const srcLen = src.length;
      for (let i = 0; i < length; i++) {
        const bgIdx = Math.floor(i * bgRatio) % srcLen;
        let env = 1;
        if (fadeSamples > 0) {
          if (i < fadeSamples) env = i / fadeSamples;
          else if (i > length - fadeSamples) env = (length - i) / fadeSamples;
        }
        dst[i] = Math.max(-1, Math.min(1, dst[i] + src[bgIdx] * bgVol * env));
      }
    }
  }

  return rendered;
}
