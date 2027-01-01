import React, { useEffect, useRef, useState } from 'react';
import { Camera, FlipHorizontal2, Pause, Play, RefreshCw, Square, Video, X } from 'lucide-react';
import { useI18n } from '../i18n';

interface TeleprompterModalProps {
  onRecordedFile: (file: File) => void;
  onClose: () => void;
}

export const TeleprompterModal: React.FC<TeleprompterModalProps> = ({ onRecordedFile, onClose }) => {
  const { tr } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prompterRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  const [scriptText, setScriptText] = useState(
    tr(
      'سلام بچه‌ها! امروز می‌خوام یه ترفند خیلی خفن بهتون یاد بدم که تولید محتواتون رو ۱۰ برابر سریع‌تر می‌کنه...\n\nنکته اول اینه که همیشه توی ۳ ثانیه اول یه قلاب قوی بذارید تا مخاطب ویدیو رو رد نکنه!\n\nاگر از این ویدیو خوشتون اومد حتماً سیو کنید و بفرستید برای دوستاتون.',
      'Hey everyone! Today I want to share a quick creator trick that makes your content workflow 10x faster...\n\nTip #1: Always open with a strong 3-second hook so viewers stop scrolling!\n\nSave this video and share it with a friend if you found it helpful.'
    )
  );
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [fontSize, setFontSize] = useState(24);
  const [scrollSpeed, setScrollSpeed] = useState(34); // px per sec
  const [mirrorCamera, setMirrorCamera] = useState(true);
  const [countdown, setCountdown] = useState(0);
  const [recording, setRecording] = useState(false);
  const [scrollPaused, setScrollPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [camError, setCamError] = useState('');
  const [editingScript, setEditingScript] = useState(true);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async (facing: 'user' | 'environment') => {
    setCamError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const low = raw.toLowerCase();
      if (low.includes('not found') || low.includes('notfound') || low.includes('device')) {
        setCamError(
          tr(
            'دوربین یا میکروفون روی این دستگاه پیدا نشد (برای ضبط، وب‌کم یا گوشی اندروید لازم است).',
            'No camera or microphone found on this device.'
          )
        );
      } else if (low.includes('denied') || low.includes('permission') || low.includes('notallowed')) {
        setCamError(
          tr(
            'دسترسی به دوربین یا میکروفون رد شد. از تنظیمات مرورگر/اپ اجازه دسترسی بدهید.',
            'Camera or microphone permission was denied. Please allow access in settings.'
          )
        );
      } else {
        setCamError(raw || tr('خطا در باز کردن دوربین.', 'Could not start camera.'));
      }
    }
  };

  useEffect(() => {
    startCamera(facingMode);
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopCamera();
    };
  }, [facingMode]);

  // Smooth auto-scroll while recording
  useEffect(() => {
    if (!recording || scrollPaused) return;
    let raf = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (prompterRef.current) {
        prompterRef.current.scrollTop += scrollSpeed * dt;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [recording, scrollPaused, scrollSpeed]);

  // Recording duration counter
  useEffect(() => {
    if (!recording) return;
    const t0 = Date.now();
    const iv = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - t0) / 1000));
    }, 500);
    return () => window.clearInterval(iv);
  }, [recording]);

  const beginRecordingNow = () => {
    const stream = streamRef.current;
    if (!stream) return;
    setEditingScript(false);
    setScrollPaused(false);
    setElapsedSec(0);
    if (prompterRef.current) prompterRef.current.scrollTop = 0;

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';

    chunksRef.current = [];
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4_500_000 } : undefined);
    recorderRef.current = rec;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: mimeType || 'video/webm' });
      if (blob.size > 1000) {
        const file = new File([blob], `teleprompter-${Date.now()}.${ext}`, { type: blob.type });
        stopCamera();
        onRecordedFile(file);
      }
    };
    rec.start(250);
    setRecording(true);
  };

  const handleStartWithCountdown = () => {
    if (recording || countdown > 0) return;
    setEditingScript(false);
    setCountdown(3);
    let cur = 3;
    const iv = window.setInterval(() => {
      cur -= 1;
      if (cur <= 0) {
        window.clearInterval(iv);
        setCountdown(0);
        beginRecordingNow();
      } else {
        setCountdown(cur);
      }
    }, 850);
  };

  const handleStopRecording = () => {
    setRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="modal-backdrop" onClick={!recording ? onClose : undefined}>
      <div className="modal-sheet modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">
            <Video size={18} />
            <h2>{tr('ضبط ویدیو با تله‌پرامپتر هوشمند (سبک Blink)', 'Smart Teleprompter Camera Recorder')}</h2>
          </div>
          <button type="button" className="icon-btn" disabled={recording} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-content teleprompter-layout">
          <div className="teleprompter-stage">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`teleprompter-video ${mirrorCamera && facingMode === 'user' ? 'mirrored' : ''}`}
            />

            {/* Scrolling Script Overlay positioned near top camera lens */}
            <div ref={prompterRef} className="teleprompter-overlay-box" dir="auto" style={{ fontSize }}>
              <div className="teleprompter-reading-guide" />
              <div style={{ paddingTop: 26, paddingBottom: 140, whiteSpace: 'pre-wrap' }}>{scriptText}</div>
            </div>

            {countdown > 0 && <div className="teleprompter-countdown">{countdown}</div>}

            {recording && (
              <div className="teleprompter-rec-badge">
                <span className="rec-dot" /> REC {mm}:{ss}
              </div>
            )}

            {camError && <div className="alert-banner" style={{ position: 'absolute', bottom: 12, insetInline: 12 }}>{camError}</div>}
          </div>

          <div className="teleprompter-controls">
            {editingScript && !recording && (
              <label className="field">
                <span>{tr('متن اسکریپت (کنار دوربین برای شما اسکرول می‌شود)', 'Teleprompter Script (scrolls near lens)')}</span>
                <textarea
                  rows={5}
                  dir="auto"
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                />
              </label>
            )}

            <div className="form-grid-2">
              <label className="range-field">
                <div>
                  <span>{tr('سرعت اسکرول متن', 'Scroll Speed')}</span>
                  <strong>{scrollSpeed} px/s</strong>
                </div>
                <input type="range" min={12} max={85} value={scrollSpeed} onChange={(e) => setScrollSpeed(Number(e.target.value))} />
              </label>
              <label className="range-field">
                <div>
                  <span>{tr('اندازه فونت متن', 'Text Size')}</span>
                  <strong>{fontSize}px</strong>
                </div>
                <input type="range" min={16} max={42} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
              </label>
            </div>

            <div className="btn-row wrap">
              {!recording ? (
                <>
                  <button
                    type="button"
                    className="btn btn-record"
                    style={{ flex: 1 }}
                    disabled={Boolean(camError) || countdown > 0}
                    onClick={handleStartWithCountdown}
                  >
                    <Camera size={16} />
                    {tr('شروع ضبط (شمارش معکوس ۳ ثانیه)', 'Start Recording (3s Countdown)')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
                  >
                    <RefreshCw size={14} />
                    {tr('تعویض دوربین', 'Flip Cam')}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${mirrorCamera ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setMirrorCamera((m) => !m)}
                  >
                    <FlipHorizontal2 size={14} />
                    {tr('آینه', 'Mirror')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setEditingScript((e) => !e)}
                  >
                    {editingScript ? tr('بستن ادیت متن', 'Hide Script') : tr('ویرایش متن', 'Edit Script')}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setScrollPaused((p) => !p)}
                  >
                    {scrollPaused ? <Play size={15} /> : <Pause size={15} />}
                    {scrollPaused ? tr('ادامه اسکرول', 'Resume Scroll') : tr('توقف اسکرول', 'Pause Scroll')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ flex: 1 }}
                    onClick={handleStopRecording}
                  >
                    <Square size={15} />
                    {tr('پایان ضبط و ساخت خودکار زیرنویس', 'Stop & Auto-Subtitle')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
