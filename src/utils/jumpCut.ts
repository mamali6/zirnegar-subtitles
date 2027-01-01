import type { SubtitleCue } from '../types';

export interface JumpCutSegment {
  srcStart: number;
  srcEnd: number;
  outStart: number;
  outEnd: number;
}

export interface JumpCutPlan {
  segments: JumpCutSegment[];
  silenceGaps: Array<{ start: number; end: number }>;
  originalDurationSec: number;
  outputDurationSec: number;
  savedSec: number;
}

/**
 * Builds a deterministic Auto Jump-Cut plan from subtitle cue timings within [trimStartSec, trimEndSec].
 * Any pause longer than `minSilenceSec` between speech cues (or at the start/end) is trimmed down
 * to natural breathing padding (`padSec`), keeping speech crisp and energetic for Reels/YouTube!
 */
export function computeJumpCutPlan(
  cues: SubtitleCue[],
  trimStartSec: number,
  trimEndSec: number,
  minSilenceSec = 0.65,
  padSec = 0.14
): JumpCutPlan {
  const clipStart = Math.max(0, trimStartSec);
  const clipEnd = Math.max(clipStart + 0.2, trimEndSec);
  const origDur = clipEnd - clipStart;

  const active = cues
    .filter((c) => !c.hidden && !c.cutFromVideo && c.end > clipStart && c.start < clipEnd)
    .map((c) => ({
      start: Math.max(clipStart, c.start - padSec),
      end: Math.min(clipEnd, c.end + padSec),
    }))
    .sort((a, b) => a.start - b.start);

  if (!active.length) {
    return {
      segments: [{ srcStart: clipStart, srcEnd: clipEnd, outStart: 0, outEnd: origDur }],
      silenceGaps: [],
      originalDurationSec: origDur,
      outputDurationSec: origDur,
      savedSec: 0,
    };
  }

  // Merge overlapping or small-gap speech intervals (< minSilenceSec)
  const merged: Array<{ start: number; end: number }> = [active[0]];
  for (let i = 1; i < active.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = active[i];
    if (cur.start - prev.end < minSilenceSec) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }

  // Keep leading/trailing edges if they're shorter than minSilenceSec
  if (merged[0].start - clipStart < minSilenceSec) {
    merged[0].start = clipStart;
  }
  if (clipEnd - merged[merged.length - 1].end < minSilenceSec) {
    merged[merged.length - 1].end = clipEnd;
  }

  const silenceGaps: Array<{ start: number; end: number }> = [];
  if (merged[0].start > clipStart + 0.05) {
    silenceGaps.push({ start: clipStart, end: merged[0].start });
  }
  for (let i = 0; i < merged.length - 1; i++) {
    silenceGaps.push({ start: merged[i].end, end: merged[i + 1].start });
  }
  if (clipEnd - merged[merged.length - 1].end > 0.05) {
    silenceGaps.push({ start: merged[merged.length - 1].end, end: clipEnd });
  }

  let outCursor = 0;
  const segments: JumpCutSegment[] = merged.map((seg) => {
    const dur = Math.max(0.05, seg.end - seg.start);
    const item: JumpCutSegment = {
      srcStart: seg.start,
      srcEnd: seg.end,
      outStart: outCursor,
      outEnd: outCursor + dur,
    };
    outCursor += dur;
    return item;
  });

  return {
    segments,
    silenceGaps,
    originalDurationSec: origDur,
    outputDurationSec: outCursor,
    savedSec: Math.max(0, origDur - outCursor),
  };
}

/**
 * Unified Descript-Style Text-Cut + Auto Jump-Cut planner!
 * - If `jumpCutEnabled` is true: removes BOTH long silent gaps AND any cue marked `cutFromVideo: true`.
 * - If `jumpCutEnabled` is false: keeps full video EXCEPT removes any cue explicitly marked `cutFromVideo: true`!
 */
export function computeUnifiedCutPlan(
  cues: SubtitleCue[],
  trimStartSec: number,
  trimEndSec: number,
  jumpCutEnabled: boolean,
  minSilenceSec = 0.65
): JumpCutPlan | null {
  const hasManualCuts = cues.some((c) => c.cutFromVideo);
  if (!jumpCutEnabled && !hasManualCuts) return null;

  if (jumpCutEnabled) {
    return computeJumpCutPlan(cues, trimStartSec, trimEndSec, minSilenceSec);
  }

  // Descript-style manual cue cuts only (keep everything except cues with cutFromVideo === true)
  const clipStart = Math.max(0, trimStartSec);
  const clipEnd = Math.max(clipStart + 0.2, trimEndSec);
  const origDur = clipEnd - clipStart;

  const cutRanges = cues
    .filter((c) => c.cutFromVideo && c.end > clipStart && c.start < clipEnd)
    .map((c) => ({
      start: Math.max(clipStart, c.start),
      end: Math.min(clipEnd, c.end),
    }))
    .sort((a, b) => a.start - b.start);

  if (!cutRanges.length) return null;

  const mergedCuts: Array<{ start: number; end: number }> = [cutRanges[0]];
  for (let i = 1; i < cutRanges.length; i++) {
    const prev = mergedCuts[mergedCuts.length - 1];
    const cur = cutRanges[i];
    if (cur.start <= prev.end + 0.06) prev.end = Math.max(prev.end, cur.end);
    else mergedCuts.push({ ...cur });
  }

  const keptRaw: Array<{ start: number; end: number }> = [];
  let cursor = clipStart;
  for (const cut of mergedCuts) {
    if (cut.start > cursor + 0.05) {
      keptRaw.push({ start: cursor, end: cut.start });
    }
    cursor = Math.max(cursor, cut.end);
  }
  if (clipEnd > cursor + 0.05) {
    keptRaw.push({ start: cursor, end: clipEnd });
  }
  if (!keptRaw.length) return null;

  let outCursor = 0;
  const segments: JumpCutSegment[] = keptRaw.map((seg) => {
    const dur = Math.max(0.05, seg.end - seg.start);
    const item: JumpCutSegment = {
      srcStart: seg.start,
      srcEnd: seg.end,
      outStart: outCursor,
      outEnd: outCursor + dur,
    };
    outCursor += dur;
    return item;
  });

  return {
    segments,
    silenceGaps: mergedCuts,
    originalDurationSec: origDur,
    outputDurationSec: outCursor,
    savedSec: Math.max(0, origDur - outCursor),
  };
}

/**
 * Maps an output timeline second `outSec` back to the corresponding source video timestamp.
 */
export function mapOutputTimeToSource(plan: JumpCutPlan, outSec: number): number {
  for (const seg of plan.segments) {
    if (outSec <= seg.outEnd + 1e-4) {
      return Math.min(seg.srcEnd, seg.srcStart + Math.max(0, outSec - seg.outStart));
    }
  }
  const last = plan.segments[plan.segments.length - 1];
  return last ? last.srcEnd : outSec;
}

/**
 * Maps a source timestamp into the compressed Jump-Cut output timeline.
 */
export function mapSourceTimeToOutput(plan: JumpCutPlan, srcSec: number): number {
  for (const seg of plan.segments) {
    if (srcSec <= seg.srcStart) return seg.outStart;
    if (srcSec <= seg.srcEnd) return seg.outStart + (srcSec - seg.srcStart);
  }
  return plan.outputDurationSec;
}

/**
 * Remaps subtitle cues (and word timestamps) to match the compressed Jump-Cut timeline!
 */
export function remapCuesForJumpCut(cues: SubtitleCue[], plan: JumpCutPlan): SubtitleCue[] {
  return cues
    .map((c) => {
      const start = mapSourceTimeToOutput(plan, c.start);
      const end = Math.max(start + 0.15, mapSourceTimeToOutput(plan, c.end));
      const words = c.words?.map((w) => ({
        ...w,
        start: mapSourceTimeToOutput(plan, w.start),
        end: Math.max(mapSourceTimeToOutput(plan, w.start) + 0.05, mapSourceTimeToOutput(plan, w.end)),
      }));
      return { ...c, start, end, words };
    })
    .filter((c) => c.end > c.start);
}

/**
 * Splices an AudioBuffer according to JumpCutPlan segments with smooth 15ms crossfades (zero clicks/pops).
 */
export function spliceAudioForJumpCut(
  processed: AudioBuffer,
  plan: JumpCutPlan,
  trimStartSec: number
): AudioBuffer {
  const sr = processed.sampleRate;
  const chCount = processed.numberOfChannels;
  const outSamples = Math.max(1, Math.ceil(plan.outputDurationSec * sr));
  const off = new OfflineAudioContext(chCount, outSamples, sr);
  const outBuf = off.createBuffer(chCount, outSamples, sr);
  const fadeSamples = Math.max(1, Math.floor(sr * 0.015)); // 15ms de-click fade

  for (const seg of plan.segments) {
    const srcOffset = Math.max(0, Math.floor((seg.srcStart - trimStartSec) * sr));
    const dstOffset = Math.max(0, Math.floor(seg.outStart * sr));
    const segSamples = Math.max(
      0,
      Math.min(
        Math.floor((seg.srcEnd - seg.srcStart) * sr),
        processed.length - srcOffset,
        outSamples - dstOffset
      )
    );
    const localFade = Math.min(fadeSamples, Math.floor(segSamples / 3));

    for (let ch = 0; ch < chCount; ch++) {
      const src = processed.getChannelData(ch);
      const dst = outBuf.getChannelData(ch);
      for (let i = 0; i < segSamples; i++) {
        let gain = 1;
        if (localFade > 0) {
          if (i < localFade) gain = i / localFade;
          else if (i >= segSamples - localFade) gain = (segSamples - 1 - i) / localFade;
        }
        dst[dstOffset + i] = src[srcOffset + i] * gain;
      }
    }
  }
  return outBuf;
}
