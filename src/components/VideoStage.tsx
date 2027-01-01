import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Move,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import {
  type AspectRatioMode,
  type CanvasFitMode,
  DISPLAY_MODE_OPTIONS,
  type SubtitleCue,
  type SubtitleDisplayMode,
  type SubtitleStyleConfig,
} from '../types';
import { analyzeCueQuality, formatShortTime } from '../subtitles/formats';
import {
  buildVideoFilterCss,
  computeDynamicZoomScale,
  drawAudiogramFrame,
  drawSubtitleOnCanvas,
  getCachedOverlayImage,
  preloadOverlayImage,
} from '../subtitles/hardsub';
import { computeUnifiedCutPlan } from '../utils/jumpCut';
import { playCaptionSfxPreview } from '../utils/audioFx';
import { extractWaveformPeaks } from '../utils/waveform';
import { useI18n } from '../i18n';

interface VideoStageProps {
  projectId: string;
  projectTitle?: string;
  mediaBlob: Blob | null;
  mediaUrl: string | null;
  isVideo: boolean;
  cues: SubtitleCue[];
  style: SubtitleStyleConfig;
  aspectPreview: AspectRatioMode;
  canvasFitMode?: CanvasFitMode;
  trimStartSec: number;
  trimEndSec: number;
  jumpCutEnabled?: boolean;
  jumpCutThresholdSec?: number;
  currentTime: number;
  duration: number;
  selectedCueId: number | null;
  onTimeUpdate: (t: number) => void;
  onDurationChange: (d: number) => void;
  onSelectCue: (cueId: number) => void;
  onUpdateCueTiming: (cueId: number, start: number, end: number) => void;
  onAttachVideo: (file: File) => void;
  onChangeDisplayMode: (mode: SubtitleDisplayMode) => void;
  onDragSubtitlePosition?: (yPositionPct: number, xOffsetPct: number) => void;
  mobilePinned?: boolean;
  onToggleMobilePin?: () => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const VideoStage: React.FC<VideoStageProps> = ({
  projectId,
  projectTitle,
  mediaBlob,
  mediaUrl,
  isVideo,
  cues,
  style,
  aspectPreview,
  canvasFitMode = 'fit-blur',
  trimStartSec,
  trimEndSec,
  jumpCutEnabled = false,
  jumpCutThresholdSec = 0.65,
  currentTime,
  duration,
  selectedCueId,
  onTimeUpdate,
  onDurationChange,
  onSelectCue,
  onUpdateCueTiming,
  onAttachVideo,
  onChangeDisplayMode,
  onDragSubtitlePosition,
  mobilePinned = false,
  onToggleMobilePin,
  videoRef,
}) => {
  const { isEn, tr } = useI18n();
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loopCue, setLoopCue] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [dragMoveMode, setDragMoveMode] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState<1 | 2 | 4>(1);
  const [jumpCutPreviewSkip, setJumpCutPreviewSkip] = useState(false);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);
  const [videoBoxCss, setVideoBoxCss] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [stageTick, setStageTick] = useState(0);
  const subDragRef = useRef<{
    startX: number;
    startY: number;
    origXOffset: number;
    origYPct: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setVideoDims(null);
  }, [mediaUrl]);

  useEffect(() => {
    const el = overlayCanvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setStageTick((n) => n + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dragging cue on timeline (move body or resize left/right handle)
  const dragStateRef = useRef<{
    cueId: number;
    kind: 'move' | 'start' | 'end';
    originX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!mediaBlob) {
      setWaveformPeaks([]);
      return;
    }
    extractWaveformPeaks(projectId, mediaBlob, 140).then((peaks) => {
      if (!cancelled) setWaveformPeaks(peaks);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, mediaBlob]);

  const activeCue = useMemo(
    () => cues.find((c) => currentTime >= c.start - 0.04 && currentTime <= c.end + 0.06) || null,
    [cues, currentTime]
  );

  // Live preview of offline Caption SFX whenever a new cue enters during playback
  const lastSfxCueIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || muted || !style.captionSfx || style.captionSfx === 'none') {
      lastSfxCueIdRef.current = activeCue?.id ?? null;
      return;
    }
    if (activeCue && activeCue.id !== lastSfxCueIdRef.current) {
      lastSfxCueIdRef.current = activeCue.id;
      playCaptionSfxPreview(style.captionSfx, style.sfxVolume ?? 0.35);
    } else if (!activeCue) {
      lastSfxCueIdRef.current = null;
    }
  }, [activeCue, muted, playing, style.captionSfx, style.sfxVolume]);

  const previewCue = useMemo(() => {
    if (activeCue) return activeCue;
    if (selectedCueId != null) {
      return cues.find((c) => c.id === selectedCueId) || cues[0] || null;
    }
    return cues[0] || null;
  }, [activeCue, cues, selectedCueId]);

  useEffect(() => {
    preloadOverlayImage(style.logoDataUrl).then(() => setStageTick((n) => n + 1));
    preloadOverlayImage(style.audiogramBgDataUrl).then(() => setStageTick((n) => n + 1));
  }, [style.logoDataUrl, style.audiogramBgDataUrl]);

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    const lastEnd = cues.reduce((m, c) => Math.max(m, c.end), 0);
    return Math.max(10, lastEnd);
  }, [duration, cues]);

  const hasManualCuts = useMemo(() => cues.some((c) => c.cutFromVideo), [cues]);

  const jumpCutPlan = useMemo(() => {
    if (!jumpCutEnabled && !jumpCutPreviewSkip && !hasManualCuts) return null;
    const end = trimEndSec > 0 ? trimEndSec : effectiveDuration;
    return computeUnifiedCutPlan(cues, trimStartSec, end, jumpCutEnabled || jumpCutPreviewSkip, jumpCutThresholdSec);
  }, [cues, effectiveDuration, hasManualCuts, jumpCutEnabled, jumpCutPreviewSkip, jumpCutThresholdSec, trimEndSec, trimStartSec]);

  // Live Jump-Cut & Descript Cut-from-Video skip during playback
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !playing || !jumpCutPlan) return;
    for (const gap of jumpCutPlan.silenceGaps) {
      if (currentTime >= gap.start + 0.04 && currentTime < gap.end - 0.05) {
        vid.currentTime = gap.end;
        break;
      }
    }
  }, [currentTime, jumpCutPlan, playing, videoRef]);

  const liveZoomScale = useMemo(
    () => (isVideo ? computeDynamicZoomScale(currentTime, cues, style) : 1),
    [cues, currentTime, isVideo, style]
  );

  const liveFilterCss = useMemo(() => buildVideoFilterCss(style), [style]);

  useEffect(() => {
    let raf = 0;
    const render = () => {
      const canvas = overlayCanvasRef.current;
      const vid = videoRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(2, Math.round(rect.width * dpr));
        const h = Math.max(2, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const t = vid ? vid.currentTime : currentTime;
          const liveIdx = cues.findIndex((c) => t >= c.start - 0.04 && t <= c.end + 0.06);
          const liveCue = liveIdx >= 0 ? cues[liveIdx] : null;
          const cueToShow = playing ? liveCue : liveCue || previewCue;
          const cueIdx = cueToShow ? cues.findIndex((c) => c.id === cueToShow.id) : -1;
          const nextCue = cueIdx >= 0 && cueIdx + 1 < cues.length ? cues[cueIdx + 1] : null;

          // Match the exact visible video frame rectangle (fixes portrait 9:16 videos inside wide desktop viewports!)
          let drawX = 0;
          let drawY = 0;
          let drawW = w;
          let drawH = h;
          const vw = vid?.videoWidth || videoDims?.w || 0;
          const vh = vid?.videoHeight || videoDims?.h || 0;
          if (aspectPreview === 'original' && isVideo && vw > 0 && vh > 0) {
            const scale = Math.min(w / vw, h / vh);
            drawW = Math.max(2, Math.round(vw * scale));
            drawH = Math.max(2, Math.round(vh * scale));
            drawX = Math.round((w - drawW) / 2);
            drawY = Math.round((h - drawH) / 2);
          }

          const cssBox = {
            left: Math.round(drawX / dpr),
            top: Math.round(drawY / dpr),
            width: Math.round(drawW / dpr),
            height: Math.round(drawH / dpr),
          };
          setVideoBoxCss((prev) =>
            prev &&
            prev.left === cssBox.left &&
            prev.top === cssBox.top &&
            prev.width === cssBox.width &&
            prev.height === cssBox.height
              ? prev
              : cssBox
          );

          ctx.save();
          ctx.beginPath();
          ctx.rect(drawX, drawY, drawW, drawH);
          ctx.clip();
          ctx.translate(drawX, drawY);
          if (!isVideo && mediaUrl) {
            const bars = Array.from({ length: 28 }, (_, bi) => {
              const pIdx = Math.min(waveformPeaks.length - 1, Math.floor(((t / Math.max(1, effectiveDuration)) * waveformPeaks.length + bi * 0.4) % Math.max(1, waveformPeaks.length)));
              const baseAmp = waveformPeaks[pIdx] || 0.25;
              return playing
                ? Math.min(1, 0.14 + baseAmp * (0.65 + 0.35 * Math.sin(t * 7 + bi * 0.6)))
                : Math.min(0.85, 0.18 + baseAmp * 0.65);
            });
            const coverImg = style.audiogramBgDataUrl ? getCachedOverlayImage(style.audiogramBgDataUrl) : null;
            drawAudiogramFrame(ctx, drawW, drawH, t, bars, style, projectTitle, coverImg);
          }
          drawSubtitleOnCanvas(
            ctx,
            drawW,
            drawH,
            cueToShow,
            t,
            // Blur mask is rendered live via GPU backdrop-filter overlay directly over <video> below
            style.blurMaskEnabled ? { ...style, blurMaskEnabled: false } : style,
            nextCue,
            null,
            t / Math.max(0.1, effectiveDuration)
          );
          ctx.restore();
        }
      }
      if (playing) {
        raf = requestAnimationFrame(render);
      }
    };
    render();
    return () => cancelAnimationFrame(raf);
  }, [cues, currentTime, effectiveDuration, mediaUrl, playing, previewCue, projectTitle, style, videoRef, aspectPreview, isVideo, videoDims, stageTick, waveformPeaks]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !loopCue || !playing) return;
    const target = cues.find((c) => c.id === selectedCueId) || activeCue;
    if (!target) return;
    if (currentTime >= target.end - 0.03) {
      vid.currentTime = target.start;
    }
  }, [activeCue, cues, currentTime, loopCue, playing, selectedCueId, videoRef]);

  // Global pointer handlers for timeline cue drag/resize
  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const ds = dragStateRef.current;
      const track = timelineRef.current;
      if (!ds || !track) return;
      const rect = track.getBoundingClientRect();
      const deltaSec = ((ev.clientX - ds.originX) / Math.max(1, rect.width)) * effectiveDuration;
      if (ds.kind === 'move') {
        const span = ds.origEnd - ds.origStart;
        const nextStart = Math.max(0, Math.min(effectiveDuration - span, ds.origStart + deltaSec));
        onUpdateCueTiming(ds.cueId, Number(nextStart.toFixed(3)), Number((nextStart + span).toFixed(3)));
      } else if (ds.kind === 'start') {
        const nextStart = Math.max(0, Math.min(ds.origEnd - 0.2, ds.origStart + deltaSec));
        onUpdateCueTiming(ds.cueId, Number(nextStart.toFixed(3)), ds.origEnd);
      } else {
        const nextEnd = Math.min(effectiveDuration, Math.max(ds.origStart + 0.2, ds.origEnd + deltaSec));
        onUpdateCueTiming(ds.cueId, ds.origStart, Number(nextEnd.toFixed(3)));
      }
    };
    const onUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [effectiveDuration, onUpdateCueTiming]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) vid.play().catch(() => {});
    else vid.pause();
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(effectiveDuration, t));
    if (videoRef.current) videoRef.current.currentTime = clamped;
    onTimeUpdate(clamped);
  };

  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragStateRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * effectiveDuration);
  };

  const stageRatioClass =
    aspectPreview === '9:16'
      ? 'ratio-9-16'
      : aspectPreview === '1:1'
        ? 'ratio-1-1'
        : aspectPreview === '16:9'
          ? 'ratio-16-9'
          : 'ratio-original';

  const hasTrim = trimStartSec > 0.05 || (trimEndSec > 0 && trimEndSec < effectiveDuration - 0.1);

  return (
    <section className="video-stage-card">
      <div className={`video-viewport ${stageRatioClass}`}>
        {mediaUrl && isVideo ? (
          <video
            ref={videoRef}
            src={mediaUrl}
            playsInline
            muted={muted}
            className={`stage-video ${aspectPreview !== 'original' && canvasFitMode === 'fill-crop' ? 'fill-crop' : ''}`}
            style={{
              ...(liveZoomScale > 1.001
                ? { transform: `scale(${liveZoomScale.toFixed(4)})`, transition: 'transform 120ms ease-out' }
                : {}),
              ...(liveFilterCss !== 'none' ? { filter: liveFilterCss } : {}),
            }}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoDims({ w: v.videoWidth, h: v.videoHeight });
              }
              if (Number.isFinite(v.duration)) {
                onDurationChange(v.duration);
              }
            }}
          />
        ) : mediaUrl && !isVideo ? (
          <div className="audio-stage-placeholder">
            <Film size={34} className="muted-icon" />
            <p>{tr('فایل صوتی متصل است — پیش‌نمایش زنده زیرنویس', 'Audio attached — Live subtitle preview')}</p>
            <audio
              ref={videoRef as unknown as React.RefObject<HTMLAudioElement>}
              src={mediaUrl}
              muted={muted}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) {
                  onDurationChange(e.currentTarget.duration);
                }
              }}
            />
          </div>
        ) : (
          <div className="no-video-placeholder">
            <Film size={34} />
            <p>{tr('فقط فایل زیرنویس باز است — برای پیش‌نمایش و چسباندن، ویدیو را متصل کنید', 'Subtitle-only mode — Attach a video to preview & burn hardsubs')}</p>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} />
              {tr('اتصال فایل ویدیو', 'Attach Video')}
            </button>
          </div>
        )}

        {/* Live GPU Blur Mask over existing hardsubs (exact WYSIWYG match with MP4 export) */}
        {style.blurMaskEnabled && videoBoxCss && (
          <div
            className="live-blur-mask-bar"
            style={{
              left: videoBoxCss.left,
              width: videoBoxCss.width,
              bottom:
                Math.max(0, (overlayCanvasRef.current?.getBoundingClientRect().height || 0) - (videoBoxCss.top + videoBoxCss.height)) +
                Math.round(videoBoxCss.height * ((style.blurMaskYPct ?? 10) / 100)),
              height: Math.round(videoBoxCss.height * ((style.blurMaskHeightPct || 14) / 100)),
              backdropFilter:
                (style.blurMaskMode || 'blur') === 'solid'
                  ? 'none'
                  : `blur(${style.blurMaskStrength || 16}px)`,
              WebkitBackdropFilter:
                (style.blurMaskMode || 'blur') === 'solid'
                  ? 'none'
                  : `blur(${style.blurMaskStrength || 16}px)`,
              background:
                (style.blurMaskMode || 'blur') === 'solid'
                  ? 'rgba(4, 7, 15, 0.94)'
                  : (style.blurMaskMode || 'blur') === 'dark-blur'
                    ? 'rgba(6, 10, 20, 0.56)'
                    : 'rgba(10, 14, 24, 0.22)',
            }}
            aria-hidden="true"
          />
        )}

        <canvas
          ref={overlayCanvasRef}
          className={`stage-subtitle-canvas ${dragMoveMode ? 'drag-move-active' : 'drag-mouse-ready'}`}
          onPointerDown={(e) => {
            if (!onDragSubtitlePosition) return;
            // On touch devices, only hijack drag when Move Text mode is enabled so page scrolling stays natural
            if (e.pointerType !== 'mouse' && !dragMoveMode) return;
            if (dragMoveMode) e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            subDragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origXOffset: style.xOffsetPct || 0,
              origYPct: style.yPositionPct,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            if (!subDragRef.current || !onDragSubtitlePosition) return;
            const dxRaw = e.clientX - subDragRef.current.startX;
            const dyRaw = subDragRef.current.startY - e.clientY;
            if (!subDragRef.current.moved && Math.hypot(dxRaw, dyRaw) < 5) return;
            subDragRef.current.moved = true;
            const rect = e.currentTarget.getBoundingClientRect();
            const boxW = Math.max(60, videoBoxCss?.width || rect.width);
            const boxH = Math.max(60, videoBoxCss?.height || rect.height);
            const dxPct = (dxRaw / boxW) * 100;
            const dyPct = (dyRaw / boxH) * 100;
            let nextX = Math.max(-35, Math.min(35, Math.round(subDragRef.current.origXOffset + dxPct)));
            if (Math.abs(nextX) <= 3) nextX = 0; // magnetic snap to center!
            const nextY = Math.max(3, Math.min(82, Math.round(subDragRef.current.origYPct + dyPct)));
            onDragSubtitlePosition(nextY, nextX);
          }}
          onPointerUp={() => {
            const wasMoved = subDragRef.current?.moved;
            subDragRef.current = null;
            if (!wasMoved && !dragMoveMode) {
              togglePlay();
            }
          }}
          onPointerCancel={() => {
            subDragRef.current = null;
          }}
        />

        {dragMoveMode && videoBoxCss && (
          <div
            className="video-drag-frame"
            style={{
              left: videoBoxCss.left,
              top: videoBoxCss.top,
              width: videoBoxCss.width,
              height: videoBoxCss.height,
            }}
            aria-hidden="true"
          />
        )}

        {dragMoveMode && (
          <div className="drag-move-hint">
            {tr('زیرنویس را با انگشت یا ماوس روی ویدیو بکشید', 'Drag directly on video to position subtitle')}
            {(style.xOffsetPct || 0) !== 0 && onDragSubtitlePosition && (
              <button
                type="button"
                className="micro-btn"
                style={{ marginInlineStart: 8, background: '#fff', color: '#0f172a' }}
                onClick={() => onDragSubtitlePosition(style.yPositionPct, 0)}
              >
                {tr('وسط‌چین', 'Center')}
              </button>
            )}
          </div>
        )}

        {showSafeZone && (
          <div
            className="reels-safezone-overlay"
            dir="ltr"
            style={
              videoBoxCss
                ? {
                    left: videoBoxCss.left,
                    top: videoBoxCss.top,
                    width: videoBoxCss.width,
                    height: videoBoxCss.height,
                    right: 'auto',
                    bottom: 'auto',
                  }
                : undefined
            }
            aria-hidden="true"
          >
            <div className="safezone-top">{tr('نوار بالا (Reels / Shorts)', 'Top Bar')}</div>
            <div className="safezone-inner-ok">{tr('ناحیه امن ✓', 'Safe Zone ✓')}</div>
            <div className="safezone-right-icons">
              <span>♡</span>
              <span>💬</span>
              <span>➤</span>
              <span>⋯</span>
            </div>
            <div className="safezone-bottom">
              {tr('ناحیه کپشن و دکمه‌های پایین (زیرنویس بالاتر باشد)', 'Caption & Audio Bar (Keep above)')}
            </div>
          </div>
        )}

        {aspectPreview !== 'original' && <span className="aspect-badge">{tr('قاب', 'Frame')} {aspectPreview}</span>}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onAttachVideo(f);
          e.target.value = '';
        }}
      />

      {/* Transport Controls */}
      <div className="transport-bar">
        <div className="transport-group">
          <button
            type="button"
            className="icon-btn primary-play"
            onClick={togglePlay}
            disabled={!mediaUrl}
            title="پخش / توقف (Space)"
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => seekTo(currentTime - 5)} title="۵ ثانیه عقب">
            <RotateCcw size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => seekTo(currentTime + 5)} title="۵ ثانیه جلو">
            <RotateCw size={16} />
          </button>
          <button
            type="button"
            className={`pill-btn ${loopCue ? 'active' : ''}`}
            onClick={() => setLoopCue((v) => !v)}
            title={tr('تکرار مداوم خط انتخاب‌شده', 'Loop selected cue')}
          >
            <Repeat size={13} />
            {tr('تکرار خط', 'Loop Cue')}
          </button>
        </div>

        <div className="timecode-readout" dir="ltr">
          <span>{formatShortTime(currentTime)}</span>
          <span className="sep">/</span>
          <span className="total">{formatShortTime(effectiveDuration)}</span>
        </div>

        <div className="transport-group">
          <button type="button" className="pill-btn" onClick={cycleSpeed} title={tr('سرعت پخش', 'Playback Speed')}>
            {speed}×
          </button>
          <button
            type="button"
            className={`pill-btn ${dragMoveMode ? 'active' : ''}`}
            onClick={() => setDragMoveMode((v) => !v)}
            title={tr('جابه‌جایی مستقیم زیرنویس روی صفحه ویدیو', 'Drag subtitle directly on video')}
          >
            <Move size={13} />
            {tr('جابه‌جایی متن', 'Move Text')}
          </button>
          <button
            type="button"
            className={`pill-btn ${showSafeZone ? 'active' : ''}`}
            onClick={() => setShowSafeZone((v) => !v)}
            title={tr('نمایش ناحیه امن اینستاگرام و تیک‌تاک', 'Show Reels / TikTok Safe Zone')}
          >
            {tr('ناحیه امن ریلز', 'Reels Safe Zone')}
          </button>
          {onToggleMobilePin && (
            <button
              type="button"
              className={`pill-btn mobile-pin-btn ${mobilePinned ? 'active' : ''}`}
              onClick={onToggleMobilePin}
              title={tr('قفل کردن پیش‌نمایش ویدیو بالای صفحه هنگام ویرایش استایل', 'Pin compact video preview while editing')}
            >
              {mobilePinned ? tr('پین ویدیو ✓', 'Pinned ✓') : tr('پین بالای صفحه', 'Pin Top')}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => setMuted((m) => !m)}
            title={muted ? tr('وصل صدا', 'Unmute') : tr('بی‌صدا', 'Mute')}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          {mediaUrl && (
            <button
              type="button"
              className="pill-btn"
              onClick={() => fileInputRef.current?.click()}
              title={tr('تغییر ویدیو', 'Replace Video')}
            >
              <Upload size={13} />
              {tr('تعویض ویدیو', 'Swap Video')}
            </button>
          )}
        </div>
      </div>

      {/* Quick Display Mode Bar */}
      <div className="display-mode-strip">
        <span className="display-mode-label">{tr('نوع نمایش:', 'Display:')}</span>
        <div className="display-mode-pills">
          {DISPLAY_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`pill-btn ${(style.displayMode || 'full') === opt.id ? 'active' : ''}`}
              title={opt.desc}
              onClick={() => onChangeDisplayMode(opt.id)}
            >
              {isEn
                ? opt.id === 'full'
                  ? 'Full'
                  : opt.id === 'chunks'
                    ? 'Chunks'
                    : opt.id === 'word-by-word'
                      ? '1-Word'
                      : opt.id === 'progressive'
                        ? 'Typewriter'
                        : opt.id === 'karaoke'
                          ? 'Karaoke'
                          : 'Lyrics'
                : opt.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Audio Waveform + Drag-to-Resize Cue Timeline */}
      <div className="timeline-header-strip">
        <span className="mini-label">
          {tr('تایم‌لاین موج صدا (لبه‌های زیرنویس را بکشید)', 'Waveform Timeline (drag cue edges)')}
        </span>
        <div className="btn-row" style={{ gap: 5 }}>
          <button
            type="button"
            className={`pill-btn ${jumpCutPreviewSkip || jumpCutEnabled ? 'active' : ''}`}
            onClick={() => setJumpCutPreviewSkip((v) => !v)}
            title={tr('پرش خودکار از روی سکوت‌ها هنگام پخش (Jump-Cut)', 'Skip silent gaps live during playback')}
          >
            <Scissors size={12} />
            {tr('پرش سکوت', 'Skip Silence')}
          </button>
          <button
            type="button"
            className="pill-btn"
            onClick={() => setTimelineZoom((z) => (z === 1 ? 2 : z === 2 ? 4 : 1))}
            title={tr('بزرگ‌نمایی تایم‌لاین موج صدا', 'Zoom waveform timeline')}
          >
            <ZoomIn size={12} />
            {timelineZoom}×
          </button>
        </div>
      </div>

      <div className="timeline-track-wrap" dir="ltr">
        <div
          ref={timelineRef}
          className="timeline-track waveform-enabled"
          style={{ width: `${timelineZoom * 100}%` }}
          onClick={handleTimelineClick}
          title="کلیک برای پرش — بلوک‌های زیرنویس یا لبه‌هایشان را برای تنظیم زمان بکشید"
        >
          {/* Audio Waveform Bars */}
          {waveformPeaks.length > 0 && (
            <div className="waveform-bars" aria-hidden="true">
              {waveformPeaks.map((amp, i) => (
                <span key={i} style={{ height: `${Math.round(amp * 100)}%` }} />
              ))}
            </div>
          )}

          {/* Visual Silence Gaps (Jump-Cut cut zones) */}
          {jumpCutPlan &&
            jumpCutPlan.silenceGaps.map((g, gi) => (
              <div
                key={`sg_${gi}`}
                className="timeline-silence-cut"
                style={{
                  left: `${Math.min(100, (g.start / effectiveDuration) * 100)}%`,
                  width: `${Math.max(0.4, ((g.end - g.start) / effectiveDuration) * 100)}%`,
                }}
                title={tr(`سکوت (${(g.end - g.start).toFixed(1)} ثانیه — حذف در Jump-Cut)`, `Silence (${(g.end - g.start).toFixed(1)}s — cut in Jump-Cut)`)}
              />
            ))}

          {/* Optional Trim Mask */}
          {hasTrim && (
            <>
              {trimStartSec > 0 && (
                <div
                  className="timeline-trim-mask"
                  style={{ left: 0, width: `${Math.min(100, (trimStartSec / effectiveDuration) * 100)}%` }}
                />
              )}
              {trimEndSec > 0 && trimEndSec < effectiveDuration && (
                <div
                  className="timeline-trim-mask"
                  style={{
                    left: `${Math.min(100, (trimEndSec / effectiveDuration) * 100)}%`,
                    right: 0,
                  }}
                />
              )}
            </>
          )}

          {/* Draggable / Resizable Subtitle Cue Blocks */}
          {cues.map((cue, idx) => {
            const leftPct = Math.min(100, (cue.start / effectiveDuration) * 100);
            const widthPct = Math.max(0.7, ((cue.end - cue.start) / effectiveDuration) * 100);
            const qc = analyzeCueQuality(cue, cues[idx + 1]);
            const isActive = activeCue?.id === cue.id;
            const isSelected = selectedCueId === cue.id;
            const hasWarn = qc.issues.length > 0;
            return (
              <div
                key={cue.id}
                className={`timeline-cue-block ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''} ${hasWarn ? 'warn' : ''}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={`#${cue.id} (${formatShortTime(cue.start)}): ${cue.text}`}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  onSelectCue(cue.id);
                  dragStateRef.current = {
                    cueId: cue.id,
                    kind: 'move',
                    originX: ev.clientX,
                    origStart: cue.start,
                    origEnd: cue.end,
                  };
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectCue(cue.id);
                  seekTo(cue.start);
                }}
              >
                {isSelected && (
                  <>
                    <span
                      className="cue-handle left"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        dragStateRef.current = {
                          cueId: cue.id,
                          kind: 'start',
                          originX: ev.clientX,
                          origStart: cue.start,
                          origEnd: cue.end,
                        };
                      }}
                    />
                    <span
                      className="cue-handle right"
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        dragStateRef.current = {
                          cueId: cue.id,
                          kind: 'end',
                          originX: ev.clientX,
                          origStart: cue.start,
                          origEnd: cue.end,
                        };
                      }}
                    />
                  </>
                )}
              </div>
            );
          })}

          <div
            className="timeline-playhead"
            style={{ left: `${Math.min(100, (currentTime / effectiveDuration) * 100)}%` }}
          />
        </div>
      </div>
    </section>
  );
};
