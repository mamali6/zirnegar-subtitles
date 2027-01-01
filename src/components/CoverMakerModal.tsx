import React, { useEffect, useRef, useState } from 'react';
import { Camera, Download, Image as ImageIcon, Sparkles, X } from 'lucide-react';
import { BUILTIN_FONTS, type SubtitleStyleConfig } from '../types';
import { downloadBlobSmart } from '../utils/fileDownload';
import { getCachedOverlayImage, preloadOverlayImage } from '../subtitles/hardsub';
import { useI18n } from '../i18n';

interface CoverMakerModalProps {
  projectTitle: string;
  videoEl: HTMLVideoElement | null;
  style: SubtitleStyleConfig;
  defaultHook?: string;
  onClose: () => void;
}

type CoverAspect = '9:16' | '16:9' | '1:1';
type CoverTemplate = 'yellow-pop' | 'red-breaking' | 'glass-card' | 'cinema-gold' | 'sticky-note' | 'neon-split';

const TEMPLATES: Array<{ id: CoverTemplate; fa: string; en: string }> = [
  { id: 'yellow-pop', fa: 'زرد وایرال ریلز', en: 'Viral Yellow Pop' },
  { id: 'red-breaking', fa: 'تیتر فوری قرمز', en: 'Red Breaking Banner' },
  { id: 'glass-card', fa: 'کارت شیشه‌ای', en: 'Frosted Glass Card' },
  { id: 'cinema-gold', fa: 'سینمایی طلایی', en: 'Cinema Gold' },
  { id: 'sticky-note', fa: 'برگه یادداشت', en: 'Sticky Paper' },
  { id: 'neon-split', fa: 'نئون پرانرژی', en: 'Neon Glow' },
];

function wrapCoverLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const raw = text.split('\n');
  const out: string[] = [];
  for (const r of raw) {
    const words = r.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const cand = `${cur} ${words[i]}`;
      if (ctx.measureText(cand).width <= maxW) cur = cand;
      else {
        out.push(cur);
        cur = words[i];
      }
    }
    out.push(cur);
  }
  return out;
}

export const CoverMakerModal: React.FC<CoverMakerModalProps> = ({
  projectTitle,
  videoEl,
  style,
  defaultHook,
  onClose,
}) => {
  const { isEn, tr } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [aspect, setAspect] = useState<CoverAspect>('9:16');
  const [template, setTemplate] = useState<CoverTemplate>('yellow-pop');
  const [headline, setHeadline] = useState(defaultHook || projectTitle || tr('تیتر جذاب ویدیو اینجا!', 'Your Viral Video Title!'));
  const [badgeText, setBadgeText] = useState(tr('نکته طلایی 🔥', 'MUST WATCH 🔥'));
  const [fontFamily, setFontFamily] = useState(style.fontFamily || 'Lalezar');
  const [fontSize, setFontSize] = useState(74);
  const [yPosPct, setYPosPct] = useState(50);
  const [darken, setDarken] = useState(0.42);
  const [customBgUrl, setCustomBgUrl] = useState<string>('');
  const [capturedFrameUrl, setCapturedFrameUrl] = useState<string>('');
  const [exporting, setExporting] = useState(false);

  const captureCurrentVideoFrame = () => {
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return;
    try {
      const c = document.createElement('canvas');
      c.width = videoEl.videoWidth;
      c.height = videoEl.videoHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, c.width, c.height);
      setCapturedFrameUrl(c.toDataURL('image/jpeg', 0.92));
      setCustomBgUrl('');
    } catch {
      // ignore tainted frame
    }
  };

  useEffect(() => {
    captureCurrentVideoFrame();
    preloadOverlayImage(style.logoDataUrl);
  }, []);

  const drawCover = async (canvas: HTMLCanvasElement, w: number, h: number) => {
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bgSrc = customBgUrl || capturedFrameUrl;
    const bgImg = bgSrc ? await preloadOverlayImage(bgSrc) : null;

    if (bgImg && bgImg.naturalWidth > 0) {
      const scale = Math.max(w / bgImg.naturalWidth, h / bgImg.naturalHeight);
      const dw = bgImg.naturalWidth * scale;
      const dh = bgImg.naturalHeight * scale;
      ctx.drawImage(bgImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#1e1b4b');
      grad.addColorStop(1, '#312e81');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Vignette & gradient scrim for instant legibility
    const scrim = ctx.createLinearGradient(0, 0, 0, h);
    scrim.addColorStop(0, `rgba(0,0,0,${Math.min(0.85, darken * 0.8)})`);
    scrim.addColorStop(0.5, `rgba(0,0,0,${darken})`);
    scrim.addColorStop(1, `rgba(0,0,0,${Math.min(0.9, darken * 1.25)})`);
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);

    // Optional PNG Brand Logo
    if (style.logoDataUrl) {
      const logo = getCachedOverlayImage(style.logoDataUrl) || (await preloadOverlayImage(style.logoDataUrl));
      if (logo) {
        const base = Math.min(w, h);
        const maxSz = Math.round(base * 0.14);
        const asp = logo.naturalWidth / Math.max(1, logo.naturalHeight);
        const lw = asp >= 1 ? maxSz : Math.round(maxSz * asp);
        const lh = asp >= 1 ? Math.round(maxSz / asp) : maxSz;
        ctx.save();
        ctx.globalAlpha = style.logoOpacity ?? 0.92;
        ctx.drawImage(logo, w - lw - Math.round(base * 0.045), Math.round(base * 0.045), lw, lh);
        ctx.restore();
      }
    }

    const scaleFactor = Math.min(w, h) / 720;
    const fSize = Math.round(fontSize * scaleFactor);
    const fontStack = `"${fontFamily}", Vazirmatn, sans-serif`;
    ctx.font = `900 ${fSize}px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapCoverLines(ctx, headline.trim() || 'زیرنگار', w * 0.84);
    const lineH = Math.round(fSize * 1.28);
    const totalH = lines.length * lineH;
    const centerY = h * (yPosPct / 100);
    const topY = centerY - totalH / 2;

    // Optional Badge above headline
    if (badgeText.trim()) {
      const bSize = Math.round(fSize * 0.42);
      ctx.save();
      ctx.font = `800 ${bSize}px ${fontStack}`;
      const bw = Math.min(w * 0.8, ctx.measureText(badgeText.trim()).width + bSize * 1.8);
      const bh = Math.round(bSize * 1.85);
      const bx = (w - bw) / 2;
      const by = topY - bh - Math.round(fSize * 0.45);
      ctx.fillStyle =
        template === 'red-breaking'
          ? '#ef4444'
          : template === 'cinema-gold'
            ? '#d97706'
            : template === 'neon-split'
              ? '#7c3aed'
              : '#facc15';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, bh / 2);
      ctx.fill();
      ctx.fillStyle = template === 'yellow-pop' || template === 'sticky-note' ? '#0f172a' : '#ffffff';
      ctx.fillText(badgeText.trim(), w / 2, by + bh / 2);
      ctx.restore();
    }

    // Template container box if applicable
    if (template === 'glass-card' || template === 'sticky-note' || template === 'red-breaking') {
      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 200);
      const padX = Math.round(fSize * 0.7);
      const padY = Math.round(fSize * 0.45);
      const boxW = Math.min(w * 0.92, maxLineW + padX * 2);
      const boxH = totalH + padY * 2;
      ctx.save();
      ctx.fillStyle =
        template === 'glass-card'
          ? 'rgba(15, 23, 42, 0.62)'
          : template === 'sticky-note'
            ? '#fef9c3'
            : 'rgba(185, 28, 28, 0.92)';
      ctx.strokeStyle =
        template === 'glass-card'
          ? 'rgba(255,255,255,0.45)'
          : template === 'sticky-note'
            ? '#111827'
            : '#fef08a';
      ctx.lineWidth = Math.max(3, Math.round(4 * scaleFactor));
      ctx.beginPath();
      ctx.roundRect((w - boxW) / 2, topY - padY, boxW, boxH, Math.round(24 * scaleFactor));
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Draw Headline Lines
    ctx.save();
    ctx.font = `900 ${fSize}px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (let i = 0; i < lines.length; i++) {
      const ly = topY + i * lineH + lineH / 2;
      const isHighlightLine = i === 0 && (template === 'yellow-pop' || template === 'neon-split');
      if (template === 'sticky-note') {
        ctx.fillStyle = '#0f172a';
        ctx.fillText(lines[i], w / 2, ly);
      } else {
        ctx.lineWidth = Math.max(4, Math.round(fSize * 0.14));
        ctx.strokeStyle = 'rgba(0,0,0,0.88)';
        ctx.shadowColor = template === 'neon-split' ? '#a855f7' : 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = template === 'neon-split' ? 28 : 16;
        ctx.strokeText(lines[i], w / 2, ly);
        ctx.fillStyle = isHighlightLine
          ? template === 'neon-split'
            ? '#38bdf8'
            : '#facc15'
          : template === 'cinema-gold'
            ? '#fde68a'
            : '#ffffff';
        ctx.fillText(lines[i], w / 2, ly);
      }
    }
    ctx.restore();
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const w = aspect === '9:16' ? 540 : aspect === '1:1' ? 640 : 800;
    const h = aspect === '9:16' ? 960 : aspect === '1:1' ? 640 : 450;
    drawCover(c, w, h);
  }, [aspect, template, headline, badgeText, fontFamily, fontSize, yPosPct, darken, customBgUrl, capturedFrameUrl]);

  const handleExportPng = async () => {
    setExporting(true);
    try {
      const off = document.createElement('canvas');
      const w = aspect === '9:16' ? 1080 : aspect === '1:1' ? 1080 : 1920;
      const h = aspect === '9:16' ? 1920 : aspect === '1:1' ? 1080 : 1080;
      await drawCover(off, w, h);
      const blob = await new Promise<Blob>((resolve, reject) => {
        off.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG failed'))), 'image/png');
      });
      const safe = (projectTitle || 'cover').replace(/[\\/:*?"<>|]/g, '_').slice(0, 48);
      await downloadBlobSmart(blob, `${safe}-cover-${aspect.replace(':', 'x')}.png`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">
            <Sparkles size={18} />
            <h2>{tr('ساخت کاور ریلز و تامبنیل یوتیوب (۱۰۰٪ آفلاین)', 'Reels Cover & YouTube Thumbnail Maker')}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-content cover-maker-layout">
          <div className="cover-preview-col">
            <canvas ref={canvasRef} className={`cover-preview-canvas ratio-${aspect.replace(':', '-')}`} />
            <div className="btn-row wrap" style={{ justifyContent: 'center', marginTop: 8 }}>
              {videoEl && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={captureCurrentVideoFrame}>
                  <Camera size={14} />
                  {tr('فریم فعلی ویدیو', 'Use Current Frame')}
                </button>
              )}
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => photoInputRef.current?.click()}>
                <ImageIcon size={14} />
                {tr('انتخاب عکس پس‌زمینه', 'Upload Photo')}
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => setCustomBgUrl(String(reader.result || ''));
                  reader.readAsDataURL(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="cover-controls-col">
            <div className="field">
              <span>{tr('ابعاد کاور', 'Cover Aspect Ratio')}</span>
              <div className="btn-row wrap">
                {(
                  [
                    ['9:16', tr('9:16 ریلز / شورتس', '9:16 Reels / Shorts')],
                    ['16:9', tr('16:9 تامبنیل یوتیوب', '16:9 YouTube')],
                    ['1:1', tr('1:1 پست اینستاگرام', '1:1 Square')],
                  ] as const
                ).map(([a, lbl]) => (
                  <button
                    key={a}
                    type="button"
                    className={`pill-btn ${aspect === a ? 'active' : ''}`}
                    onClick={() => setAspect(a)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span>{tr('قالب گرافیکی کاور', 'Visual Template')}</span>
              <div className="btn-row wrap">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`pill-btn ${template === t.id ? 'active' : ''}`}
                    onClick={() => setTemplate(t.id)}
                  >
                    {isEn ? t.en : t.fa}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span>{tr('تیتر اصلی کاور', 'Main Headline')}</span>
              <textarea rows={2} dir="auto" value={headline} onChange={(e) => setHeadline(e.target.value)} />
            </label>

            <div className="form-grid-2">
              <label className="field">
                <span>{tr('برچسب بالای تیتر (اختیاری)', 'Top Badge (Optional)')}</span>
                <input type="text" dir="auto" value={badgeText} onChange={(e) => setBadgeText(e.target.value)} />
              </label>
              <label className="field">
                <span>{tr('فونت تیتر', 'Headline Font')}</span>
                <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
                  {BUILTIN_FONTS.map((f) => (
                    <option key={f.family} value={f.family}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="form-grid-2">
              <label className="range-field">
                <div>
                  <span>{tr('اندازه فونت', 'Font Size')}</span>
                  <strong>{fontSize}px</strong>
                </div>
                <input type="range" min={36} max={120} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
              </label>
              <label className="range-field">
                <div>
                  <span>{tr('موقعیت عمودی تیتر', 'Vertical Position')}</span>
                  <strong>{yPosPct}%</strong>
                </div>
                <input type="range" min={20} max={82} value={yPosPct} onChange={(e) => setYPosPct(Number(e.target.value))} />
              </label>
            </div>

            <label className="range-field">
              <div>
                <span>{tr('تیرگی پس‌زمینه برای خوانایی متن', 'Background Contrast Scrim')}</span>
                <strong>{Math.round(darken * 100)}%</strong>
              </div>
              <input type="range" min={0} max={0.8} step={0.05} value={darken} onChange={(e) => setDarken(Number(e.target.value))} />
            </label>

            <button type="button" className="btn btn-record" style={{ width: '100%' }} disabled={exporting} onClick={handleExportPng}>
              <Download size={16} />
              {exporting
                ? tr('در حال ساخت فایل باکیفیت...', 'Rendering High-Res PNG...')
                : tr('دانلود کاور با کیفیت Full HD (PNG)', 'Download Full HD Cover (PNG)')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
