import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  Hash,
  Languages,
  Palette,
  Scissors,
  Sparkles,
  StopCircle,
  Trash2,
  Upload,
  Video,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  type AspectRatioMode,
  BUILTIN_FONTS,
  type CanvasFitMode,
  type CaptionSfxChoice,
  DISPLAY_MODE_OPTIONS,
  type DownloadProgress,
  type PresetCategory,
  STYLE_PRESETS,
  type StylePresetId,
  type SubtitleAnimation,
  type SubtitleCue,
  type SubtitleProject,
  type SubtitleStyleConfig,
  type TopLabelStyle,
} from '../types';
import { CAPTION_SFX_OPTIONS, playCaptionSfxPreview } from '../utils/audioFx';
import { prepareSocialPostOffline } from '../utils/preparePost';
import {
  deleteCustomStyleTemplate,
  loadSavedStyles,
  saveCustomStyleTemplate,
  type SavedStyleTemplate,
} from '../utils/savedStyles';
import { cuesToAss, cuesToPlainText, cuesToSrt, cuesToVtt, formatShortTime } from '../subtitles/formats';
import {
  burnSubtitlesToVideo,
  type HardsubBitrate,
  type HardsubEngineMode,
  isWebCodecsMp4Supported,
} from '../subtitles/hardsub';
import { normalizeTranslateLang, TRANSLATE_LANGS } from '../translate/languages';
import { loadGlossary } from '../translate/glossary';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { addCustomFontFile, deleteCustomFont, listAndLoadCustomFonts } from '../utils/customFonts';
import { downloadBlobSmart, downloadTextSmart } from '../utils/fileDownload';
import { acquireWakeLock } from '../utils/wakeLock';

interface StyleAndExportPanelProps {
  mode: 'style' | 'export';
  project: SubtitleProject;
  mediaBlob: Blob | null;
  currentTime: number;
  aspectRatio: AspectRatioMode;
  canvasFitMode: CanvasFitMode;
  trimStartSec: number;
  trimEndSec: number;
  onTrimChange: (start: number, end: number) => void;
  onAspectRatioChange: (a: AspectRatioMode) => void;
  onCanvasFitModeChange: (m: CanvasFitMode) => void;
  onUpdateStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  onTranslatedForBurn: (cues: SubtitleCue[], originalCues: SubtitleCue[], tgtLang: string, bilingual: boolean) => void;
  onDownloadProgress: (p: DownloadProgress | null) => void;
}

export const StyleAndExportPanel: React.FC<StyleAndExportPanelProps> = ({
  mode,
  project,
  mediaBlob,
  currentTime,
  aspectRatio,
  canvasFitMode,
  trimStartSec,
  trimEndSec,
  onTrimChange,
  onAspectRatioChange,
  onCanvasFitModeChange,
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
  const [engineMode, setEngineMode] = useState<HardsubEngineMode>(
    isWebCodecsMp4Supported() ? 'auto-mp4' : 'compat'
  );
  const [bidiFix, setBidiFix] = useState(true);
  const [burning, setBurning] = useState(false);
  const [burnStage, setBurnStage] = useState('');
  const [burnRatio, setBurnRatio] = useState(0);
  const [burnError, setBurnError] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [customFonts, setCustomFonts] = useState<Array<{ id: string; family: string; fileName: string }>>([]);
  const [presetCat, setPresetCat] = useState<PresetCategory | 'saved'>('all');
  const [savedTemplates, setSavedTemplates] = useState<SavedStyleTemplate[]>(() => loadSavedStyles());
  const [newTemplateName, setNewTemplateName] = useState('');
  const [customCaptionText, setCustomCaptionText] = useState('');
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const preparedPost = useMemo(
    () => prepareSocialPostOffline(project.cues, project.title),
    [project.cues, project.title]
  );

  useEffect(() => {
    setCustomCaptionText(preparedPost.caption);
  }, [preparedPost.caption]);

  useEffect(() => {
    listAndLoadCustomFonts().then(setCustomFonts).catch(() => {});
  }, []);

  const safeBaseName = (project.title || 'zirnegar-subtitle')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 60);

  const flashSaved = (msg: string) => {
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(''), 3600);
  };

  const handleUploadFont = async (file: File) => {
    try {
      const rec = await addCustomFontFile(file);
      setCustomFonts((prev) => [...prev, rec]);
      onUpdateStyle({ fontFamily: rec.family });
      flashSaved(`فونت «${rec.fileName}» اضافه و فعال شد!`);
    } catch {
      flashSaved('خطا در خواندن فایل فونت (فرمت TTF / OTF / WOFF2 معتبر انتخاب کنید).');
    }
  };

  const handleExportText = async (ext: 'srt' | 'vtt' | 'ass' | 'txt' | 'txt-ts') => {
    if (!project.cues.length) return;
    if (ext === 'srt') {
      await downloadTextSmart(
        cuesToSrt(project.cues, style.bilingualOrder, bidiFix),
        `${safeBaseName}.srt`,
        'application/x-subrip;charset=utf-8'
      );
      flashSaved('فایل SRT (سازگار با VLC، تلویزیون و پریمیر) ذخیره شد.');
    } else if (ext === 'vtt') {
      await downloadTextSmart(
        cuesToVtt(project.cues, style.bilingualOrder, bidiFix),
        `${safeBaseName}.vtt`,
        'text/vtt;charset=utf-8'
      );
      flashSaved('فایل WebVTT ذخیره شد.');
    } else if (ext === 'ass') {
      await downloadTextSmart(cuesToAss(project.cues, style, project.title), `${safeBaseName}.ass`, 'text/plain;charset=utf-8');
      flashSaved('فایل ASS (با حفظ فونت، رنگ و گوینده‌ها) ذخیره شد.');
    } else if (ext === 'txt') {
      await downloadTextSmart('\uFEFF' + cuesToPlainText(project.cues, false), `${safeBaseName}.txt`, 'text/plain;charset=utf-8');
      flashSaved('متن ساده ذخیره شد.');
    } else {
      await downloadTextSmart('\uFEFF' + cuesToPlainText(project.cues, true), `${safeBaseName}-timed.txt`, 'text/plain;charset=utf-8');
      flashSaved('متن زمان‌دار ذخیره شد.');
    }
  };

  const handleCopySrt = async () => {
    await navigator.clipboard.writeText(cuesToSrt(project.cues, style.bilingualOrder, bidiFix).replace(/^\uFEFF/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendToAvanegar = async () => {
    const plain = cuesToPlainText(project.cues, false);
    if (!plain.trim()) return;
    try {
      await navigator.clipboard.writeText(plain);
    } catch {
      // ignore
    }
    const encoded = encodeURIComponent(plain.slice(0, 1800));
    window.open(`https://avanegar-tinyasr.dffdsasdasdas.workers.dev/?importText=${encoded}`, '_blank', 'noopener');
    flashSaved('متن زیرنویس کپی شد و در آوانگار باز شد.');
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

      if (burnTranslateMode !== 'none' && srcLang !== burnTargetLang) {
        const baseCues = project.originalCues?.length ? project.originalCues : project.cues;
        setBurnStage('مرحله ۱ از ۲ — ترجمه آفلاین زیرنویس با TinyTranslate...');
        cuesToBurn = await tinyTranslateEngine.translateSubtitles(baseCues, srcLang, burnTargetLang, {
          bilingual: burnTranslateMode === 'bilingual',
          glossary: loadGlossary(),
          signal: ac.signal,
          onDownload: (p) => onDownloadProgress(p),
          onProgress: (done, total) => setBurnRatio((done / Math.max(1, total)) * 0.35),
        });
        onDownloadProgress(null);
        onTranslatedForBurn(cuesToBurn, baseCues, burnTargetLang, burnTranslateMode === 'bilingual');
      }

      const baseOffset = burnTranslateMode !== 'none' && srcLang !== burnTargetLang ? 0.35 : 0;
      const weight = 1 - baseOffset;

      const { blob, ext } = await burnSubtitlesToVideo(mediaBlob, cuesToBurn, {
        style,
        aspectRatio,
        canvasFitMode,
        bitrate,
        engineMode,
        trimStartSec,
        trimEndSec: trimEndSec > 0 ? trimEndSec : undefined,
        signal: ac.signal,
        onProgress: (ratio, _cur, _tot, eng) => {
          setBurnStage(
            `در حال ساخت ویدیوی زیرنویس‌دار (${eng || 'Hardsub'})...`
          );
          setBurnRatio(baseOffset + ratio * weight);
        },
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
            <h3>استایل‌های آماده (سبک کپشنو — پیش‌نمایش زنده روی ویدیو)</h3>
          </div>

          {/* Captiono-style Category Tabs */}
          <div className="preset-cat-tabs">
            {(
              [
                ['all', 'همه'],
                ['popular', 'محبوب'],
                ['dynamic', 'پویا ✨'],
                ['glass', 'شیشه‌ای'],
                ['labels', 'برچسب خاص'],
                ['saved', `ذخیره‌شده (${savedTemplates.length})`],
              ] as Array<[PresetCategory | 'saved', string]>
            ).map(([catId, catLabel]) => (
              <button
                key={catId}
                type="button"
                className={`pill-btn ${presetCat === catId ? 'active' : ''}`}
                onClick={() => setPresetCat(catId)}
              >
                {catLabel}
              </button>
            ))}
          </div>

          {presetCat === 'saved' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="inline-form">
                <input
                  type="text"
                  placeholder="نام قالب اختصاصی شما (مثلاً ریلز پیج من)..."
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const next = saveCustomStyleTemplate(newTemplateName || 'قالب اختصاصی', style);
                    setSavedTemplates(next);
                    setNewTemplateName('');
                    flashSaved('قالب استایل فعلی شما ذخیره شد!');
                  }}
                >
                  ذخیره استایل فعلی
                </button>
              </div>
              {savedTemplates.length === 0 ? (
                <div className="empty-mini">هنوز قالبی ذخیره نکرده‌اید. تنظیمات دلخواهتان را بچینید و ذخیره کنید.</div>
              ) : (
                <div className="preset-grid">
                  {savedTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="preset-card"
                      style={{ cursor: 'pointer' }}
                      onClick={() => onUpdateStyle(tpl.style)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{tpl.name}</strong>
                        <button
                          type="button"
                          className="icon-btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSavedTemplates(deleteCustomStyleTemplate(tpl.id));
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <span>{STYLE_PRESETS[tpl.style.preset]?.label || tpl.style.preset} • {tpl.style.fontFamily}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="preset-visual-grid">
              {(Object.keys(STYLE_PRESETS) as StylePresetId[])
                .filter((pid) => presetCat === 'all' || STYLE_PRESETS[pid].category === presetCat)
                .map((pid) => {
                  const p = STYLE_PRESETS[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      className={`preset-visual-card ${style.preset === pid ? 'active' : ''}`}
                      onClick={() => onUpdateStyle(p.patch)}
                      title={p.desc}
                    >
                      {p.badge && <span className="preset-mini-badge">{p.badge}</span>}
                      <div className={`preset-swatch swatch-${pid}`}>
                        {pid === 'viral-pill' ? (
                          <span>
                            فقط با <mark>یک</mark> ضربه
                          </span>
                        ) : pid === 'viral-yellow-pop' ? (
                          <span>
                            <mark>فقط با یک</mark> <em className="dim">ضربه</em>
                          </span>
                        ) : pid === 'dynamic-spotlight' ? (
                          <span>
                            <mark>فقط با</mark> <em className="dim">یک ضربه</em>
                          </span>
                        ) : pid === 'viral-duo' ? (
                          <span>
                            فقط با <mark>یک ضربه</mark>
                          </span>
                        ) : pid === 'typewriter-cursor' ? (
                          <span>
                            اضافه کردن<i className="caret" />
                          </span>
                        ) : (
                          <span>فقط با یک ضربه</span>
                        )}
                      </div>
                      <strong className="preset-visual-name">{p.label}</strong>
                    </button>
                  );
                })}
            </div>
          )}
        </div>

        {/* Captiono-style Magic Split: Hook vs Rest */}
        <div className="section-card">
          <div className="section-head compact">
            <Wand2 size={16} />
            <h3>استایل متفاوت قلاب شروع (Magic Split)</h3>
          </div>
          <p className="muted-hint" style={{ margin: '0 0 8px' }}>
            چند ثانیه اول ویدیو (Hook) را با یک استایل پرانرژی متفاوت نشان بده تا مخاطب در ریلز مکث کند، سپس بقیه ویدیو با استایل اصلی پخش شود.
          </p>
          <div className="form-grid-2">
            <label className="field">
              <span>مدت زمان قلاب شروع (ثانیه)</span>
              <select
                value={style.hookEndSec || 0}
                onChange={(e) => onUpdateStyle({ hookEndSec: Number(e.target.value) })}
              >
                <option value={0}>خاموش (یک استایل برای کل ویدیو)</option>
                <option value={3}>۳ ثانیه اول</option>
                <option value={5}>۵ ثانیه اول (پیشنهادی ریلز)</option>
                <option value={8}>۸ ثانیه اول</option>
                <option value={12}>۱۲ ثانیه اول</option>
              </select>
            </label>
            <label className="field">
              <span>استایل ثانیه‌های قلاب (Hook)</span>
              <select
                value={style.hookPreset || 'viral-yellow-pop'}
                disabled={!style.hookEndSec}
                onChange={(e) => onUpdateStyle({ hookPreset: e.target.value as StylePresetId })}
              >
                {(Object.keys(STYLE_PRESETS) as StylePresetId[]).map((pid) => (
                  <option key={pid} value={pid}>
                    {STYLE_PRESETS[pid].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Captiono-style Offline Audio FX: Caption SFX + Voice Denoise */}
        <div className="section-card">
          <div className="section-head compact">
            <Volume2 size={16} />
            <h3>صدا و افکت صوتی زیرنویس (۱۰۰٪ آفلاین)</h3>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={Boolean(style.voiceDenoise)}
              onChange={(e) => onUpdateStyle({ voiceDenoise: e.target.checked })}
            />
            <span>حذف نویز محیط + تقویت شفافیت صدا (Voice Enhance DSP در خروجی MP4)</span>
          </label>
          <div className="form-grid-2" style={{ marginTop: 8 }}>
            <label className="field">
              <span>افکت صوتی ورود زیرنویس (Caption SFX)</span>
              <select
                value={style.captionSfx || 'none'}
                onChange={(e) => {
                  const sfx = e.target.value as CaptionSfxChoice;
                  onUpdateStyle({ captionSfx: sfx });
                  if (sfx !== 'none') playCaptionSfxPreview(sfx, style.sfxVolume ?? 0.35);
                }}
              >
                {CAPTION_SFX_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <span>تست افکت صوتی</span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={!style.captionSfx || style.captionSfx === 'none'}
                onClick={() => playCaptionSfxPreview(style.captionSfx || 'none', style.sfxVolume ?? 0.35)}
              >
                <Volume2 size={14} />
                پخش تست صدا
              </button>
            </div>
          </div>
          {style.captionSfx && style.captionSfx !== 'none' && (
            <label className="range-field">
              <div>
                <span>بلندی صدای افکت</span>
                <strong>{Math.round((style.sfxVolume ?? 0.35) * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.85}
                step={0.05}
                value={style.sfxVolume ?? 0.35}
                onChange={(e) => onUpdateStyle({ sfxVolume: Number(e.target.value) })}
              />
            </label>
          )}
        </div>

        {/* Captiono-style Top Pinned Hook Title Label */}
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>برچسب عنوان ثابت بالای ویدیو (تیتر قلاب ریلز)</h3>
          </div>
          <div className="form-grid-2">
            <label className="field">
              <span>متن تیتر بالا (اختیاری)</span>
              <input
                type="text"
                dir="auto"
                placeholder="مثلاً: اضافه کردن قالب حرفه‌ای..."
                value={style.topLabelText || ''}
                onChange={(e) => onUpdateStyle({ topLabelText: e.target.value })}
              />
            </label>
            <label className="field">
              <span>استایل برچسب بالا</span>
              <select
                value={style.topLabelStyle || 'glass'}
                onChange={(e) => onUpdateStyle({ topLabelStyle: e.target.value as TopLabelStyle })}
              >
                <option value="glass">شیشه‌ای مات (Glass)</option>
                <option value="dark">مشکی کلاسیک</option>
                <option value="gradient">گرادیان رنگی</option>
                <option value="gold">برچسب طلایی لوکس</option>
                <option value="neon">شیشه نئون درخشان</option>
              </select>
            </label>
          </div>
        </div>

        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>فونت فارسی، آپلود فونت دلخواه، رنگ و جایگاه</h3>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span>فونت زیرنویس</span>
              <select
                value={style.fontFamily}
                onChange={(e) => onUpdateStyle({ fontFamily: e.target.value })}
              >
                <optgroup label="فونت‌های فارسی آفلاین">
                  {BUILTIN_FONTS.map((f) => (
                    <option key={f.family} value={f.family}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                {customFonts.length > 0 && (
                  <optgroup label="فونت‌های آپلودی شما">
                    {customFonts.map((cf) => (
                      <option key={cf.id} value={cf.family}>
                        {cf.fileName}
                      </option>
                    ))}
                  </optgroup>
                )}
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

          <div className="btn-row wrap">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => fontInputRef.current?.click()}>
              <Upload size={13} />
              آپلود فونت دلخواه (.ttf / .woff2 / .otf)
            </button>
            {customFonts.map((cf) => (
              <span key={cf.id} className="glossary-chip">
                {cf.fileName}
                <button
                  type="button"
                  onClick={async () => {
                    await deleteCustomFont(cf.id);
                    setCustomFonts((prev) => prev.filter((x) => x.id !== cf.id));
                    if (style.fontFamily === cf.family) onUpdateStyle({ fontFamily: 'Vazirmatn' });
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
          <input
            ref={fontInputRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadFont(f);
              e.target.value = '';
            }}
          />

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

          {/* Captiono Typography Fine-Tuning: Line Height, Letter Spacing, Text Opacity */}
          <div className="form-grid-2">
            <label className="range-field">
              <div>
                <span>فاصله بین خطوط</span>
                <strong>{(style.lineHeightScale ?? 1.42).toFixed(2)}×</strong>
              </div>
              <input
                type="range"
                min={1.15}
                max={1.9}
                step={0.05}
                value={style.lineHeightScale ?? 1.42}
                onChange={(e) => onUpdateStyle({ lineHeightScale: Number(e.target.value) })}
              />
            </label>

            <label className="range-field">
              <div>
                <span>شفافیت متن</span>
                <strong>{Math.round((style.textOpacity ?? 1) * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={style.textOpacity ?? 1}
                onChange={(e) => onUpdateStyle({ textOpacity: Number(e.target.value) })}
              />
            </label>
          </div>

          <label className="range-field">
            <div>
              <span>فاصله حروف (Letter Spacing)</span>
              <strong>{style.letterSpacingPx ?? 0}px</strong>
            </div>
            <input
              type="range"
              min={0}
              max={8}
              step={1}
              value={style.letterSpacingPx ?? 0}
              onChange={(e) => onUpdateStyle({ letterSpacingPx: Number(e.target.value) })}
            />
          </label>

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
              <span>هایلایت کلمه فعال (کارائوکه)</span>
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

          {(style.karaokeHighlight || style.displayMode === 'karaoke') && (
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

        {savedMsg && <div className="inline-toast success">{savedMsg}</div>}
      </div>
    );
  }

  // Export & Hardsub Panel
  const maxDur = Math.max(1, project.durationSec || 60);
  const effEnd = trimEndSec > 0 ? trimEndSec : maxDur;

  return (
    <div className="panel-body">
      <div className="section-card highlight-card">
        <div className="section-head">
          <Video size={18} />
          <div>
            <h3>چسباندن دائمی زیرنویس روی ویدیو (Hardsub آفلاین)</h3>
            <p>پشتیبانی از موتور سریع WebCodecs با خروجی MP4 واقعی (H.264+AAC) و برش بازهٔ دلخواه.</p>
          </div>
        </div>

        {/* Trim Video Range */}
        {project.isVideo && project.durationSec > 1 && (
          <div className="trim-box">
            <div className="progress-meta">
              <span>
                <Scissors size={13} style={{ verticalAlign: 'middle' }} /> برش بازهٔ خروجی (Trim):
              </span>
              <strong dir="ltr">
                {formatShortTime(trimStartSec)} → {formatShortTime(effEnd)} ({formatShortTime(Math.max(0, effEnd - trimStartSec))})
              </strong>
            </div>
            <div className="btn-row wrap">
              <button
                type="button"
                className="pill-btn"
                onClick={() => onTrimChange(Number(currentTime.toFixed(1)), Math.max(currentTime + 1, effEnd))}
              >
                شروع برش = الان ({formatShortTime(currentTime)})
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => onTrimChange(Math.min(trimStartSec, Math.max(0, currentTime - 1)), Number(currentTime.toFixed(1)))}
              >
                پایان برش = الان
              </button>
              {(trimStartSec > 0 || (trimEndSec > 0 && trimEndSec < maxDur)) && (
                <button type="button" className="pill-btn" onClick={() => onTrimChange(0, 0)}>
                  کل ویدیو
                </button>
              )}
            </div>
          </div>
        )}

        <div className="field">
          <span>
            <Languages size={13} style={{ verticalAlign: 'middle' }} /> ترجمه قبل از چسباندن (اختیاری)
          </span>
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
            <span>
              <Zap size={12} style={{ verticalAlign: 'middle' }} /> موتور رندر ویدیو
            </span>
            <select
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as HardsubEngineMode)}
              disabled={burning}
            >
              <option value="auto-mp4" disabled={!isWebCodecsMp4Supported()}>
                رندر سریع MP4 واقعی (WebCodecs H.264)
              </option>
              <option value="compat">رندر سازگار لحظه‌ای (MediaRecorder)</option>
            </select>
          </label>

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
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span>کیفیت کدگذاری ویدیو</span>
            <select value={bitrate} onChange={(e) => setBitrate(e.target.value as HardsubBitrate)} disabled={burning}>
              <option value="compact">فشرده — حجم کم (2 Mbps)</option>
              <option value="standard">استاندارد — متعادل (4 Mbps)</option>
              <option value="high">عالی — کیفیت بالا (8 Mbps)</option>
            </select>
          </label>

          {aspectRatio !== 'original' && (
            <label className="field">
              <span>حالت کادر ویدیو (Fit / Fill)</span>
              <select
                value={canvasFitMode}
                onChange={(e) => onCanvasFitModeChange(e.target.value as CanvasFitMode)}
                disabled={burning}
              >
                <option value="fit-blur">فیت کامل + پس‌زمینه مات (Fit)</option>
                <option value="fill-crop">پرکردن تمام کادر بدون حاشیه (Fill)</option>
              </select>
            </label>
          )}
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
          <h3>خروجی فایل زیرنویس (VLC، تلویزیون، پریمیر، یوتیوب)</h3>
        </div>

        <label className="switch-label">
          <input type="checkbox" checked={bidiFix} onChange={(e) => setBidiFix(e.target.checked)} />
          <span>اصلاح خودکار راست‌به‌چپ (BiDi / RLM) برای ترکیب فارسی و انگلیسی در VLC و تلویزیون</span>
        </label>

        <div className="export-grid">
          <button type="button" className="export-tile" onClick={() => handleExportText('srt')}>
            <FileText size={18} />
            <strong>فایل SRT</strong>
            <span>استاندارد جهانی (UTF-8 BOM فارسی)</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('ass')}>
            <FileCode2 size={18} />
            <strong>فایل ASS استایل‌دار</strong>
            <span>حفظ فونت، رنگ، کادر و گوینده‌ها</span>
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

        <div className="btn-row wrap" style={{ marginTop: 8 }}>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleExportText('txt')}>
            دانلود متن ساده (.txt)
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleCopySrt}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'کپی شد!' : 'کپی متن SRT'}
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleSendToAvanegar}>
            <ExternalLink size={14} />
            ارسال متن به آوانگار
          </button>
        </div>
      </div>

      {/* Captiono-style Offline Prepare Post (Reels/YouTube Caption + Hooks + Hashtags) */}
      {project.cues.length > 0 && (
        <div className="section-card prepare-post-box">
          <div className="section-head compact">
            <Hash size={16} />
            <h3>آماده‌ساز کپشن، تیتر قلاب و هشتگ پست (آفلاین)</h3>
          </div>
          <p className="muted-hint" style={{ margin: '0 0 6px' }}>
            روی هر تیتر پیشنهادی بزنید تا به‌عنوان برچسب ثابت بالای ویدیو (Top Hook) تنظیم شود:
          </p>
          <div className="hook-list">
            {preparedPost.hooks.map((hk, i) => (
              <button
                key={i}
                type="button"
                className="hook-pill-btn"
                onClick={() => {
                  onUpdateStyle({ topLabelText: hk.replace(/^[🔥⚡✅]\s*/, '') });
                  flashSaved('تیتر قلاب روی برچسب بالای ویدیو قرار گرفت!');
                }}
              >
                {hk}
              </button>
            ))}
          </div>

          <textarea
            className="prepare-caption-area"
            rows={5}
            dir="auto"
            value={customCaptionText}
            onChange={(e) => setCustomCaptionText(e.target.value)}
          />

          <div className="hashtag-cloud">
            {preparedPost.hashtags.map((tag) => (
              <span key={tag} className="hashtag-chip">
                {tag}
              </span>
            ))}
          </div>

          <div className="btn-row wrap" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={async () => {
                await navigator.clipboard.writeText(customCaptionText);
                flashSaved('کپشن و هشتگ‌های پست کپی شد!');
              }}
            >
              <Copy size={13} />
              کپی کامل کپشن و هشتگ‌ها
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(preparedPost.hashtags.join(' '));
                flashSaved('فقط هشتگ‌ها کپی شد!');
              }}
            >
              <Hash size={13} />
              کپی فقط هشتگ‌ها
            </button>
          </div>
        </div>
      )}

      {savedMsg && <div className="inline-toast success">{savedMsg}</div>}
    </div>
  );
};
