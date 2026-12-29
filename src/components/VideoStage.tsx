import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  type AspectRatioMode,
  DISPLAY_MODE_OPTIONS,
  type SubtitleCue,
  type SubtitleDisplayMode,
  type SubtitleStyleConfig,
} from '../types';
import { analyzeCueQuality, formatShortTime } from '../subtitles/formats';
import { drawSubtitleOnCanvas } from '../subtitles/hardsub';

interface VideoStageProps {
  mediaUrl: string | null;
  isVideo: boolean;
  cues: SubtitleCue[];
  style: SubtitleStyleConfig;
  aspectPreview: AspectRatioMode;
  currentTime: number;
  duration: number;
  selectedCueId: number | null;
  onTimeUpdate: (t: number) => void;
  onDurationChange: (d: number) => void;
  onSelectCue: (cueId: number) => void;
  onAttachVideo: (file: File) => void;
  onChangeDisplayMode: (mode: SubtitleDisplayMode) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const VideoStage: React.FC<VideoStageProps> = ({
  mediaUrl,
  isVideo,
  cues,
  style,
  aspectPreview,
  currentTime,
  duration,
  selectedCueId,
  onTimeUpdate,
  onDurationChange,
  onSelectCue,
  onAttachVideo,
  onChangeDisplayMode,
  videoRef,
}) => {
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loopCue, setLoopCue] = useState(false);

  const activeCue = useMemo(
    () => cues.find((c) => currentTime >= c.start - 0.04 && currentTime <= c.end + 0.06) || null,
    [cues, currentTime]
  );

  // Selected cue fallback when paused and not inside any cue so style changes are always visible!
  const previewCue = useMemo(() => {
    if (activeCue) return activeCue;
    if (selectedCueId != null) {
      return cues.find((c) => c.id === selectedCueId) || cues[0] || null;
    }
    return cues[0] || null;
  }, [activeCue, cues, selectedCueId]);

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    const lastEnd = cues.reduce((m, c) => Math.max(m, c.end), 0);
    return Math.max(10, lastEnd);
  }, [duration, cues]);

  // Draw pixel-accurate WYSIWYG subtitle overlay onto canvas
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
          drawSubtitleOnCanvas(ctx, w, h, cueToShow, t, style, nextCue);
        }
      }
      if (playing) {
        raf = requestAnimationFrame(render);
      }
    };
    render();
    return () => cancelAnimationFrame(raf);
  }, [cues, currentTime, playing, previewCue, style, videoRef, aspectPreview]);

  // Loop current selected/active cue if enabled
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !loopCue || !playing) return;
    const target = cues.find((c) => c.id === selectedCueId) || activeCue;
    if (!target) return;
    if (currentTime >= target.end - 0.03) {
      vid.currentTime = target.start;
    }
  }, [activeCue, cues, currentTime, loopCue, playing, selectedCueId, videoRef]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(effectiveDuration, t));
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    onTimeUpdate(clamped);
  };

  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    // Timeline flows left-to-right (0% -> 100%) for natural video editing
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

  return (
    <section className="video-stage-card">
      <div className={`video-viewport ${stageRatioClass}`}>
        {mediaUrl && isVideo ? (
          <video
            ref={videoRef}
            src={mediaUrl}
            playsInline
            muted={muted}
            className="stage-video"
            onClick={togglePlay}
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
        ) : mediaUrl && !isVideo ? (
          <div className="audio-stage-placeholder">
            <Film size={34} className="muted-icon" />
            <p>فایل صوتی متصل است — پیش‌نمایش زنده زیرنویس</p>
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
            <p>فقط فایل زیرنویس باز است — برای پیش‌نمایش و چسباندن، ویدیو را متصل کنید</p>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} />
              اتصال فایل ویدیو
            </button>
          </div>
        )}

        <canvas ref={overlayCanvasRef} className="stage-subtitle-canvas" />

        {aspectPreview !== 'original' && (
          <span className="aspect-badge">قاب {aspectPreview}</span>
        )}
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
          <button type="button" className="icon-btn primary-play" onClick={togglePlay} disabled={!mediaUrl} title="پخش / توقف (Space)">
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
            title="تکرار مداوم خط انتخاب‌شده"
          >
            <Repeat size={13} />
            تکرار خط
          </button>
        </div>

        <div className="timecode-readout" dir="ltr">
          <span>{formatShortTime(currentTime)}</span>
          <span className="sep">/</span>
          <span className="total">{formatShortTime(effectiveDuration)}</span>
        </div>

        <div className="transport-group">
          <button type="button" className="pill-btn" onClick={cycleSpeed} title="سرعت پخش">
            {speed}×
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'وصل صدا' : 'بی‌صدا'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          {mediaUrl && (
            <button type="button" className="pill-btn" onClick={() => fileInputRef.current?.click()} title="تغییر ویدیو">
              <Upload size={13} />
              تعویض ویدیو
            </button>
          )}
        </div>
      </div>

      {/* Quick Display Mode Bar */}
      <div className="display-mode-strip">
        <span className="display-mode-label">نوع نمایش:</span>
        <div className="display-mode-pills">
          {DISPLAY_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`pill-btn ${(style.displayMode || 'full') === opt.id ? 'active' : ''}`}
              title={opt.desc}
              onClick={() => onChangeDisplayMode(opt.id)}
            >
              {opt.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Cue Timeline */}
      <div className="timeline-track-wrap" dir="ltr">
        <div className="timeline-track" onClick={handleTimelineClick} title="برای پرش روی تایم‌لاین کلیک کنید">
          {cues.map((cue, idx) => {
            const leftPct = Math.min(100, (cue.start / effectiveDuration) * 100);
            const widthPct = Math.max(0.45, ((cue.end - cue.start) / effectiveDuration) * 100);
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
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectCue(cue.id);
                  seekTo(cue.start);
                }}
              />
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
