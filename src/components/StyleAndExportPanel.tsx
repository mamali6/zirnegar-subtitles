import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Film,
  Languages,
  Palette,
  Sparkles,
  StopCircle,
  Video,
} from 'lucide-react';
import {
  type AspectRatioMode,
  DISPLAY_MODE_OPTIONS,
  type DownloadProgress,
  type FontFamilyChoice,
  STYLE_PRESETS,
  type StylePresetId,
  type SubtitleAnimation,
  type SubtitleCue,
  type SubtitleProject,
  type SubtitleStyleConfig,
} from '../types';
import { cuesToAss, cuesToPlainText, cuesToSrt, cuesToVtt } from '../subtitles/formats';
import { burnSubtitlesToVideo, type HardsubBitrate } from '../subtitles/hardsub';
import { normalizeTranslateLang, TRANSLATE_LANGS } from '../translate/languages';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { downloadBlobSmart, downloadTextSmart } from '../utils/fileDownload';
import { acquireWakeLock } from '../utils/wakeLock';

interface StyleAndExportPanelProps {
  mode: 'style' | 'export';
  project: SubtitleProject;
  mediaBlob: Blob | null;
  aspectRatio: AspectRatioMode;
  onAspectRatioChange: (a: AspectRatioMode) => void;
  onUpdateStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  onTranslatedForBurn: (cues: SubtitleCue[], originalCues: SubtitleCue[], tgtLang: string, bilingual: boolean) => void;
  onDownloadProgress: (p: DownloadProgress | null) => void;
}

export const StyleAndExportPanel: React.FC<StyleAndExportPanelProps> = ({
  mode,
  project,
  mediaBlob,
  aspectRatio,
  onAspectRatioChange,
  onUpdateStyle,
  onTranslatedForBurn,
  onDownloadProgress,
}) => {
  const { style } = project;
  const srcLang = normalizeTranslateLang(project.language || 'en');
  const [burnTranslateMode, setBurnTranslateMode] = useState<'none' | 'translate' | 'bilingual'>(
    srcLang !== 'fa' && !project.translatedLang ? 'translate' : 'none'
  );
  const [burnTargetLang, setBurnTargetLang] = useState(srcLang === 'fa' ? 'en' : 'fa');
  const [bitrate, setBitrate] = useState<HardsubBitrate>('standard');
  const [burning, setBurning] = useState(false);
  const [burnStage, setBurnStage] = useState('');
  const [burnRatio, setBurnRatio] = useState(0);
  const [burnError, setBurnError] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const safeBaseName = (project.title || 'zirnegar-subtitle')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 60);

  const flashSaved = (msg: string) => {
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const handleExportText = async (ext: 'srt' | 'vtt' | 'ass' | 'txt' | 'txt-ts') => {
    if (!project.cues.length) return;
    if (ext === 'srt') {
      await downloadTextSmart(cuesToSrt(project.cues, style.bilingualOrder), `${safeBaseName}.srt`, 'application/x-subrip;charset=utf-8');
      flashSaved('فایل SRT ذخیره شد.');
    } else if (ext === 'vtt') {
      await downloadTextSmart(cuesToVtt(project.cues, style.bilingualOrder), `${safeBaseName}.vtt`, 'text/vtt;charset=utf-8');
      flashSaved('فایل WebVTT ذخیره شد.');
    } else if (ext === 'ass') {
      await downloadTextSmart(cuesToAss(project.cues, style, project.title), `${safeBaseName}.ass`, 'text/plain;charset=utf-8');
      flashSaved('فایل ASS (همراه با فونت و استایل کامل) ذخیره شد.');
    } else if (ext === 'txt') {
      await downloadTextSmart('\uFEFF' + cuesToPlainText(project.cues, false), `${safeBaseName}.txt`, 'text/plain;charset=utf-8');
      flashSaved('متن ساده ذخیره شد.');
    } else {
      await downloadTextSmart('\uFEFF' + cuesToPlainText(project.cues, true), `${safeBaseName}-timed.txt`, 'text/plain;charset=utf-8');
      flashSaved('متن زمان‌دار ذخیره شد.');
    }
  };

  const handleCopySrt = async () => {
    await navigator.clipboard.writeText(cuesToSrt(project.cues, style.bilingualOrder).replace(/^\uFEFF/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleStartHardsub = async () => {
    if (!mediaBlob || !project.isVideo) {
      setBurnError('ابتدا یک فایل ویدیو به پروژه متصل کنید.');
      return;
    }
    if (!project.cues.length) {
      setBurnError('زیرنویسی برای چسباندن وجود ندارد.');
      return;
    }

    setBurnError('');
    setBurning(true);
    setBurnRatio(0);
    const ac = new AbortController();
    abortRef.current = ac;
    const wake = await acquireWakeLock();

    try {
      let cuesToBurn = project.cues;

      // Optional Stage 1: Translate before burn
      if (burnTranslateMode !== 'none' && srcLang !== burnTargetLang) {
        const baseCues = project.originalCues?.length ? project.originalCues : project.cues;
        setBurnStage('مرحله ۱ از ۲ — ترجمه آفلاین زیرنویس با TinyTranslate...');
        cuesToBurn = await tinyTranslateEngine.translateSubtitles(baseCues, srcLang, burnTargetLang, {
          bilingual: burnTranslateMode === 'bilingual',
          signal: ac.signal,
          onDownload: (p) => onDownloadProgress(p),
          onProgress: (done, total) => setBurnRatio((done / Math.max(1, total)) * 0.35),
        });
        onDownloadProgress(null);
        onTranslatedForBurn(cuesToBurn, baseCues, burnTargetLang, burnTranslateMode === 'bilingual');
      }

      // Stage 2: Render Hardsub Video
      setBurnStage(
        burnTranslateMode !== 'none' && srcLang !== burnTargetLang
          ? 'مرحله ۲ از ۲ — چسباندن زیرنویس روی فریم‌های ویدیو...'
          : 'در حال چسباندن زیرنویس و صدا روی ویدیو...'
      );

      const baseOffset = burnTranslateMode !== 'none' && srcLang !== burnTargetLang ? 0.35 : 0;
      const weight = 1 - baseOffset;

      const { blob, ext } = await burnSubtitlesToVideo(mediaBlob, cuesToBurn, {
        style,
        aspectRatio,
        bitrate,
        signal: ac.signal,
        onProgress: (ratio) => setBurnRatio(baseOffset + ratio * weight),
      });

      const suffix = aspectRatio !== 'original' ? `-${aspectRatio.replace(':', 'x')}` : '';
      const outName = `${safeBaseName}-subtitled${suffix}.${ext}`;
      await downloadBlobSmart(blob, outName);
      flashSaved(`ویدیوی زیرنویس‌دار (${outName}) آماده و ذخیره شد!`);
    } catch (err) {
      setBurnError(err instanceof Error ? err.message : 'خطا در ساخت ویدیو');
    } finally {
      onDownloadProgress(null);
      await wake.release();
      setBurning(false);
      setBurnStage('');
      abortRef.current = null;
    }
  };

  if (mode === 'style') {
    return (
      <div className="panel-body">
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>نوع نمایش زیرنویس (کامل، تکه‌تکه، تک‌کلمه، تایپی و...)</h3>
          </div>
          <div className="preset-grid">
            {DISPLAY_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`preset-card ${(style.displayMode || 'full') === opt.id ? 'active' : ''}`}
                onClick={() =>
                  onUpdateStyle({
                    displayMode: opt.id,
                    karaokeHighlight: opt.id === 'karaoke',
                  })
                }
              >
                <strong>{opt.label}</strong>
                <span>{opt.desc}</span>
              </button>
            ))}
          </div>

          <div className="form-grid-2">
            {(style.displayMode || 'full') === 'chunks' && (
              <label className="field">
                <span>تعداد کلمه در هر تکه</span>
                <select
                  value={style.chunkWordCount || 3}
                  onChange={(e) => onUpdateStyle({ chunkWordCount: Number(e.target.value) })}
                >
                  <option value={2}>۲ کلمه (خیلی سریع — تیک‌تاک)</option>
                  <option value={3}>۳ کلمه (پیشنهادی ریلز/شورتس)</option>
                  <option value={4}>۴ کلمه (متعادل)</option>
                </select>
              </label>
            )}

            <label className="field">
              <span>انیمیشن ورود هر خط / تکه</span>
              <select
                value={style.animation || 'fade'}
                onChange={(e) => onUpdateStyle({ animation: e.target.value as SubtitleAnimation })}
              >
                <option value="none">بدون افکت (فوری)</option>
                <option value="fade">محو نرم (Fade)</option>
                <option value="pop">پاپ بزرگ‌نمایی (ریلز)</option>
                <option value="slide">اسلاید نرم از پایین</option>
              </select>
            </label>
          </div>
        </div>

        <div className="section-card">
          <div className="section-head compact">
            <Palette size={16} />
            <h3>استایل‌های آماده (پیش‌نمایش زنده روی ویدیو)</h3>
          </div>
          <div className="preset-grid">
            {(Object.keys(STYLE_PRESETS) as StylePresetId[]).map((pid) => {
              const p = STYLE_PRESETS[pid];
              return (
                <button
                  key={pid}
                  type="button"
                  className={`preset-card ${style.preset === pid ? 'active' : ''}`}
                  onClick={() => onUpdateStyle(p.patch)}
                >
                  <strong>{p.label}</strong>
                  <span>{p.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>تنظیمات دقیق فونت، رنگ و جایگاه</h3>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span>فونت زیرنویس</span>
              <select
                value={style.fontFamily}
                onChange={(e) => onUpdateStyle({ fontFamily: e.target.value as FontFamilyChoice })}
              >
                <option value="Vazirmatn">وزیرمتن (پیشنهادی فارسی)</option>
                <option value="system-ui">فونت سیستم</option>
                <option value="Georgia">سریف (سینمایی)</option>
                <option value="monospace">مونواسپیس (تایپ‌رایتر)</option>
              </select>
            </label>

            <label className="field">
              <span>ضخامت فونت</span>
              <select
                value={style.fontWeight}
                onChange={(e) => onUpdateStyle({ fontWeight: Number(e.target.value) as 500 | 700 | 800 })}
              >
                <option value={500}>متوسط (Medium)</option>
                <option value={700}>ضخیم (Bold)</option>
                <option value={800}>خیلی ضخیم (ExtraBold)</option>
              </select>
            </label>
          </div>

          <label className="range-field">
            <div>
              <span>اندازه فونت</span>
              <strong>{style.fontSizePct.toFixed(1)}%</strong>
            </div>
            <input
              type="range"
              min={2.6}
              max={8.0}
              step={0.2}
              value={style.fontSizePct}
              onChange={(e) => onUpdateStyle({ fontSizePct: Number(e.target.value) })}
            />
          </label>

          <label className="range-field">
            <div>
              <span>ارتفاع از پایین کادر</span>
              <strong>{style.yPositionPct}%</strong>
            </div>
            <input
              type="range"
              min={3}
              max={82}
              step={1}
              value={style.yPositionPct}
              onChange={(e) => onUpdateStyle({ yPositionPct: Number(e.target.value) })}
            />
          </label>

          <div className="color-row">
            <label className="color-chip">
              <span>رنگ متن اصلی</span>
              <input
                type="color"
                value={style.textColor}
                onChange={(e) => onUpdateStyle({ textColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>رنگ خط دوم (دوزبانه)</span>
              <input
                type="color"
                value={style.secondaryColor}
                onChange={(e) => onUpdateStyle({ secondaryColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>رنگ دورخط</span>
              <input
                type="color"
                value={style.outlineColor}
                onChange={(e) => onUpdateStyle({ outlineColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>رنگ کادر</span>
              <input
                type="color"
                value={style.boxColor}
                onChange={(e) => onUpdateStyle({ boxColor: e.target.value })}
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="range-field">
              <div>
                <span>ضخامت دورخط</span>
                <strong>{style.outlineWidth}px</strong>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                step={1}
                value={style.outlineWidth}
                onChange={(e) => onUpdateStyle({ outlineWidth: Number(e.target.value) })}
              />
            </label>

            <label className="range-field">
              <div>
                <span>سایه متن</span>
                <strong>{style.shadowBlur}px</strong>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={style.shadowBlur}
                onChange={(e) => onUpdateStyle({ shadowBlur: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="toggle-row">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={style.boxEnabled}
                onChange={(e) => onUpdateStyle({ boxEnabled: e.target.checked })}
              />
              <span>کادر پس‌زمینه پشت زیرنویس</span>
            </label>

            <label className="switch-label">
              <input
                type="checkbox"
                checked={style.karaokeHighlight}
                onChange={(e) => onUpdateStyle({ karaokeHighlight: e.target.checked })}
              />
              <span>هایلایت کلمه‌به‌کلمه (کارائوکه)</span>
            </label>
          </div>

          {style.boxEnabled && (
            <div className="form-grid-2">
              <label className="range-field">
                <div>
                  <span>شفافیت کادر</span>
                  <strong>{Math.round(style.boxOpacity * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={style.boxOpacity}
                  onChange={(e) => onUpdateStyle({ boxOpacity: Number(e.target.value) })}
                />
              </label>

              <label className="range-field">
                <div>
                  <span>گردی گوشه کادر</span>
                  <strong>{style.boxRadius}px</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={28}
                  step={2}
                  value={style.boxRadius}
                  onChange={(e) => onUpdateStyle({ boxRadius: Number(e.target.value) })}
                />
              </label>
            </div>
          )}

          {style.karaokeHighlight && (
            <div className="color-row">
              <label className="color-chip">
                <span>رنگ کلمه فعال (کارائوکه)</span>
                <input
                  type="color"
                  value={style.highlightColor}
                  onChange={(e) => onUpdateStyle({ highlightColor: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>

        <div className="section-card">
          <div className="section-head compact">
            <Film size={16} />
            <h3>واترمارک کانال / آیدی (اختیاری)</h3>
          </div>
          <div className="form-grid-2">
            <label className="field">
              <span>متن واترمارک (مثلاً @MyChannel)</span>
              <input
                type="text"
                dir="auto"
                placeholder="@Zirnegar"
                value={style.watermarkText}
                onChange={(e) => onUpdateStyle({ watermarkText: e.target.value })}
              />
            </label>
            <label className="field">
              <span>جایگاه واترمارک</span>
              <select
                value={style.watermarkPosition}
                onChange={(e) =>
                  onUpdateStyle({
                    watermarkPosition: e.target.value as SubtitleStyleConfig['watermarkPosition'],
                  })
                }
              >
                <option value="top-left">بالا چپ</option>
                <option value="top-right">بالا راست</option>
                <option value="bottom-left">پایین چپ</option>
                <option value="bottom-right">پایین راست</option>
              </select>
            </label>
          </div>
        </div>
      </div>
    );
  }

  // Export & Hardsub Panel
  return (
    <div className="panel-body">
      {/* Hardsub Video Renderer */}
      <div className="section-card highlight-card">
        <div className="section-head">
          <Video size={18} />
          <div>
            <h3>چسباندن دائمی زیرنویس روی ویدیو (Hardsub آفلاین)</h3>
            <p>با همان فونت، رنگ، استایل و واترمارکی که روی پیش‌نمایش می‌بینید مستقیم خروجی ویدیو بگیرید.</p>
          </div>
        </div>

        <div className="field">
          <span><Languages size={13} style={{ verticalAlign: 'middle' }} /> ترجمه قبل از چسباندن (اختیاری)</span>
          <select
            value={burnTranslateMode}
            onChange={(e) => setBurnTranslateMode(e.target.value as 'none' | 'translate' | 'bilingual')}
            disabled={burning}
          >
            <option value="none">همین زیرنویس فعلی را مستقیم بچسبان</option>
            <option value="translate">ابتدا با TinyTranslate ترجمه کن، بعد بچسبان</option>
            <option value="bilingual">ابتدا زیرنویس دوزبانه بساز، بعد بچسبان</option>
          </select>
        </div>

        {burnTranslateMode !== 'none' && (
          <div className="field">
            <span>زبان مقصد ترجمه قبل از چسباندن</span>
            <select value={burnTargetLang} onChange={(e) => setBurnTargetLang(e.target.value)} disabled={burning}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nameFa} ({l.nativeName})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-grid-2">
          <label className="field">
            <span>نسبت تصویر خروجی</span>
            <select
              value={aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as AspectRatioMode)}
              disabled={burning}
            >
              <option value="original">ابعاد اصلی ویدیو</option>
              <option value="9:16">عمودی 9:16 (ریلز / شورتس + پس‌زمینه مات)</option>
              <option value="1:1">مربع 1:1 (پست اینستاگرام)</option>
              <option value="16:9">افقی 16:9 (یوتیوب)</option>
            </select>
          </label>

          <label className="field">
            <span>کیفیت کدگذاری ویدیو</span>
            <select value={bitrate} onChange={(e) => setBitrate(e.target.value as HardsubBitrate)} disabled={burning}>
              <option value="compact">فشرده — حجم کم (2 Mbps)</option>
              <option value="standard">استاندارد — متعادل (4 Mbps)</option>
              <option value="high">عالی — کیفیت بالا (8 Mbps)</option>
            </select>
          </label>
        </div>

        {burning && (
          <div className="progress-box">
            <div className="progress-meta">
              <span>{burnStage}</span>
              <span>{Math.round(burnRatio * 100)}٪</span>
            </div>
            <div className="progress-bar">
              <div style={{ width: `${Math.round(burnRatio * 100)}%` }} />
            </div>
          </div>
        )}

        {burnError && <div className="error-banner">{burnError}</div>}

        <div className="btn-row">
          {!burning ? (
            <button
              type="button"
              className="btn btn-accent full"
              disabled={!mediaBlob || !project.isVideo || !project.cues.length}
              onClick={handleStartHardsub}
            >
              <Video size={16} />
              {burnTranslateMode === 'none'
                ? 'ساخت و دانلود ویدیوی زیرنویس‌دار'
                : 'ترجمه خودکار و ساخت ویدیوی زیرنویس‌دار'}
            </button>
          ) : (
            <button type="button" className="btn btn-danger full" onClick={() => abortRef.current?.abort()}>
              <StopCircle size={16} />
              لغو ساخت ویدیو
            </button>
          )}
        </div>
      </div>

      {/* Subtitle File Exports */}
      <div className="section-card">
        <div className="section-head compact">
          <Download size={16} />
          <h3>خروجی فایل زیرنویس (مناسب VLC، پریمیر، یوتیوب و...)</h3>
        </div>

        <div className="export-grid">
          <button type="button" className="export-tile" onClick={() => handleExportText('srt')}>
            <FileText size={18} />
            <strong>فایل SRT</strong>
            <span>استاندارد جهانی (UTF-8 BOM فارسی)</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('ass')}>
            <FileCode2 size={18} />
            <strong>فایل ASS استایل‌دار</strong>
            <span>حفظ فونت، رنگ، کادر و دوزبانه</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('vtt')}>
            <FileText size={18} />
            <strong>فایل WebVTT</strong>
            <span>مناسب وب، یوتیوب و پلیرهای مدرن</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('txt-ts')}>
            <FileText size={18} />
            <strong>متن زمان‌دار TXT</strong>
            <span>متن کامل با برچسب ثانیه</span>
          </button>
        </div>

        <div className="btn-row wrap" style={{ marginTop: 10 }}>
          <button type="button" className="btn btn-sm" onClick={() => handleExportText('txt')}>
            دانلود متن ساده (.txt)
          </button>
          <button type="button" className="btn btn-sm" onClick={handleCopySrt}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'کپی شد!' : 'کپی متن SRT'}
          </button>
        </div>
      </div>

      {savedMsg && <div className="inline-toast success">{savedMsg}</div>}
    </div>
  );
};
