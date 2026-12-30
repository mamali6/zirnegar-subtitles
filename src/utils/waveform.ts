// Offline audio waveform peak extractor for the interactive subtitle timeline

const peakCache = new Map<string, number[]>();

export async function extractWaveformPeaks(
  cacheKey: string,
  mediaBlob: Blob,
  barCount = 160
): Promise<number[]> {
  const hit = peakCache.get(cacheKey);
  if (hit) return hit;

  // Skip decoding ultra-massive (>180 MB) video blobs in RAM to keep mobile smooth
  if (mediaBlob.size > 180 * 1024 * 1024) return [];

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return [];

  const ctx = new AudioCtx();
  try {
    const arrayBuf = await mediaBlob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const channel = audioBuf.getChannelData(0);
    const totalSamples = channel.length;
    if (!totalSamples) return [];

    const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(totalSamples, start + blockSize);
      const step = Math.max(1, Math.floor((end - start) / 64));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j += step) {
        sum += Math.abs(channel[j]);
        count++;
      }
      const avg = count > 0 ? sum / count : 0;
      peaks.push(avg);
      if (avg > maxPeak) maxPeak = avg;
    }

    const normalized = peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
    peakCache.set(cacheKey, normalized);
    return normalized;
  } catch {
    return [];
  } finally {
    await ctx.close().catch(() => {});
  }
}
