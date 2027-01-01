import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  ImageDown,
  Italic,
  Languages,
  Music,
  Palette,
  Scissors,
  Sparkles,
  Star,
  StopCircle,
  Strikethrough,
  Trash2,
  Underline,
  Upload,
  Video,
  Volume2,
  Wand2,
  Zap,
  ZoomIn,
} from 'lucide-react';
import {
  type AspectRatioMode,
  BUILTIN_FONTS,
  type CanvasFitMode,
  type CaptionSfxChoice,
  COLOR_PALETTE_SWATCHES,
  DISPLAY_MODE_OPTIONS,
  type DownloadProgress,
  type PresetCategory,
  STYLE_PRESETS,
  type StylePresetId,
  type SubtitleAnimation,
  type SubtitleCue,
  type SubtitleProject,
  type SubtitleStyleConfig,
  type SubtitleTextAlign,
  type TopLabelStyle,
  VIDEO_COLOR_FILTERS,
  type VideoColorFilterId,
} from '../types';
import { CAPTION_SFX_OPTIONS, playCaptionSfxPreview } from '../utils/audioFx';
import { prepareSocialPostOffline } from '../utils/preparePost';
import {
  formatYoutubeChaptersText,
  generateYoutubeChaptersOffline,
  suggestViralClipsOffline,
} from '../utils/viralClips';
import {
  deleteCustomStyleTemplate,
  exportBrandKitsJson,
  getDefaultBrandKitId,
  importBrandKitsJson,
  loadSavedStyles,
  saveCustomStyleTemplate,
  setDefaultBrandKitId,
  type SavedStyleTemplate,
} from '../utils/savedStyles';
import { computeJumpCutPlan } from '../utils/jumpCut';
import { buildOfflineTtsDubBuffer, isNativeTtsAvailable, speakCuePreviewWeb } from '../utils/ttsDubbing';
import { isNativeFfmpegAvailable, type NativeFfmpegToolMode, runFastMediaTool } from '../utils/nativeFfmpeg';
import { cuesToAss, cuesToPlainText, cuesToSingleTrackSrt, cuesToSrt, cuesToVtt, formatShortTime } from '../subtitles/formats';
import {
  burnSubtitlesToVideo,
  type HardsubBitrate,
  type HardsubEngineMode,
  isWebCodecsMp4Supported,
  renderCueToTransparentPng,
} from '../subtitles/hardsub';
import { normalizeTranslateLang, TRANSLATE_LANGS } from '../translate/languages';
import { loadGlossary } from '../translate/glossary';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { addCustomFontFile, deleteCustomFont, listAndLoadCustomFonts } from '../utils/customFonts';
import { downloadBlobSmart, downloadTextSmart } from '../utils/fileDownload';
import { acquireWakeLock } from '../utils/wakeLock';
import { useI18n } from '../i18n';

interface StyleAndExportPanelProps {
  mode: 'style' | 'export';
  project: SubtitleProject;
  mediaBlob: Blob | null;
  currentTime: number;
  selectedCueId?: number | null;
  aspectRatio: AspectRatioMode;
  canvasFitMode: CanvasFitMode;
  trimStartSec: number;
  trimEndSec: number;
  jumpCutEnabled: boolean;
  jumpCutThresholdSec: number;
  onJumpCutChange: (enabled: boolean, thresholdSec: number) => void;
  onOpenCoverMaker: () => void;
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
  selectedCueId,
  aspectRatio,
  canvasFitMode,
  trimStartSec,
  trimEndSec,
  jumpCutEnabled,
  jumpCutThresholdSec,
  onJumpCutChange,
  onOpenCoverMaker,
  onTrimChange,
  onAspectRatioChange,
  onCanvasFitModeChange,
  onUpdateStyle,
  onTranslatedForBurn,
  onDownloadProgress,
}) => {
  const { isEn, tr } = useI18n();
  const { style } = project;
  const srcLang = normalizeTranslateLang(project.language || 'en');
  const [burnTranslateMode, setBurnTranslateMode] = useState<'none' | 'translate' | 'bilingual'>(
    srcLang !== 'fa' && !project.translatedLang ? 'translate' : 'none'
  );
  const [burnTargetLang, setBurnTargetLang] = useState(srcLang === 'fa' ? 'en' : 'fa');
  const [bitrate, setBitrate] = useState<HardsubBitrate>('standard');
  const [exportSpeed, setExportSpeed] = useState<number>(1);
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
  const [styleSub, setStyleSub] = useState<'presets' | 'typo' | 'effects' | 'brand'>('presets');
  const [exportSub, setExportSub] = useState<'video' | 'files' | 'viral'>('video');
  const [savedTemplates, setSavedTemplates] = useState<SavedStyleTemplate[]>(() => loadSavedStyles());
  const [defaultKitId, setDefaultKitIdState] = useState<string>(() => getDefaultBrandKitId());
  const [newTemplateName, setNewTemplateName] = useState('');
  const [customCaptionText, setCustomCaptionText] = useState('');
  const [bgMusicFile, setBgMusicFile] = useState<File | null>(null);
  const [bgMusicVolume, setBgMusicVolume] = useState(0.18);
  const [bgMusicDucking, setBgMusicDucking] = useState(true);
  const [voiceVolume, setVoiceVolume] = useState(1.0);
  const [ttsDubEnabled, setTtsDubEnabled] = useState(false);
  const [ttsDubLang, setTtsDubLang] = useState(() => project.translatedLang || project.language || 'fa');
  const [ttsDubRate, setTtsDubRate] = useState(1.05);
  const [ffBusy, setFfBusy] = useState('');
  const hasNativeTts = isNativeTtsAvailable();
  const hasNativeFfmpeg = isNativeFfmpegAvailable();
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const bgMusicInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const kitImportRef = useRef<HTMLInputElement | null>(null);
  const audiogramBgRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const resizeImageToDataUrl = (file: File, maxDim: number): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Image read failed'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image'));
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(2, Math.round(img.width * scale));
          c.height = Math.max(2, Math.round(img.height * scale));
          c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/png'));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const jumpCutPreview = useMemo(() => {
    const end = trimEndSec > 0 ? trimEndSec : Math.max(1, project.durationSec || 1);
    return computeJumpCutPlan(project.cues, trimStartSec, end, jumpCutThresholdSec);
  }, [jumpCutThresholdSec, project.cues, project.durationSec, trimEndSec, trimStartSec]);

  const preparedPost = useMemo(
    () => prepareSocialPostOffline(project.cues, project.title),
    [project.cues, project.title]
  );

  const viralClips = useMemo(
    () => suggestViralClipsOffline(project.cues, project.durationSec || 0),
    [project.cues, project.durationSec]
  );

  const ytChapters = useMemo(
    () => generateYoutubeChaptersOffline(project.cues, project.durationSec || 0),
    [project.cues, project.durationSec]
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
    if (!mediaBlob) {
      setBurnError(tr('ابتدا یک فایل ویدیو یا صدا به پروژه متصل کنید.', 'Please attach a video or audio file first.'));
      return;
    }
    if (!project.cues.length) {
      setBurnError(tr('زیرنویسی برای چسباندن وجود ندارد.', 'There are no subtitles to render.'));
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

      let ttsDubBuffer: AudioBuffer | null = null;
      if (ttsDubEnabled && hasNativeTts) {
        setBurnStage(tr('ساخت صدای دوبله آفلاین (Android Text-to-Speech)...', 'Synthesizing offline TTS voiceover...'));
        ttsDubBuffer = await buildOfflineTtsDubBuffer(
          cuesToBurn,
          ttsDubLang,
          Math.max(1, project.durationSec || 60),
          48000,
          ttsDubRate,
          (done, total) => setBurnRatio(baseOffset + (done / Math.max(1, total)) * (weight * 0.25))
        );
      }

      const { blob, ext } = await burnSubtitlesToVideo(mediaBlob, cuesToBurn, {
        style,
        aspectRatio,
        canvasFitMode,
        bitrate,
        engineMode,
        trimStartSec,
        trimEndSec: trimEndSec > 0 ? trimEndSec : undefined,
        bgMusicBlob: bgMusicFile,
        bgMusicVolume,
        bgMusicDucking,
        voiceVolume,
        ttsDubBuffer,
        ttsDubVolume: 1.0,
        jumpCutEnabled,
        jumpCutThresholdSec,
        exportSpeed,
        isAudioOnly: !project.isVideo,
        audiogramTitle: project.title,
        signal: ac.signal,
        onProgress: (ratio, _cur, _tot, eng) => {
          setBurnStage(
            `در حال ساخت ویدیوی زیرنویس‌دار (${eng || 'Hardsub'})...`
          );
          const renderStart = ttsDubBuffer ? baseOffset + weight * 0.25 : baseOffset;
          const renderWeight = ttsDubBuffer ? weight * 0.75 : weight;
          setBurnRatio(renderStart + ratio * renderWeight);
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
        <div className="subtab-bar" role="tablist">
          {(
            [
              ['presets', tr('قالب‌ها', 'Presets')],
              ['typo', tr('فونت و رنگ', 'Font & Color')],
              ['effects', tr('ویدیو و صدا', 'Video & Audio')],
              ['brand', tr('برند و پایان', 'Brand & Outro')],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={styleSub === id}
              className={`subtab-btn ${styleSub === id ? 'active' : ''}`}
              onClick={() => setStyleSub(id)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {styleSub === 'presets' && (
          <>
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>{tr('نوع نمایش زیرنویس (کامل، تکه‌تکه، تک‌کلمه، تایپی و...)', 'Subtitle Display Mode (Full, Chunks, 1-Word, Typewriter...)')}</h3>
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
                <strong>
                  {isEn
                    ? opt.id === 'full'
                      ? 'Full Sentence (Classic)'
                      : opt.id === 'chunks'
                        ? 'Chunks (2–4 Words)'
                        : opt.id === 'word-by-word'
                          ? 'Word-by-Word Pop'
                          : opt.id === 'progressive'
                            ? 'Progressive Typewriter'
                            : opt.id === 'karaoke'
                              ? 'Karaoke Word Highlight'
                              : 'Scrolling Lyrics (2 Lines)'
                    : opt.label}
                </strong>
                <span>
                  {isEn
                    ? opt.id === 'full'
                      ? 'Display full subtitle cue at once'
                      : opt.id === 'chunks'
                        ? 'Short 2–4 word bursts ideal for Reels/Shorts'
                        : opt.id === 'word-by-word'
                          ? 'One word at a time synced with voice'
                          : opt.id === 'progressive'
                            ? 'Words appear one by one and stay'
                            : opt.id === 'karaoke'
                              ? 'Highlight active spoken word with color/pill'
                              : 'Active line bold + dimmed preview of next line'
                    : opt.desc}
                </span>
              </button>
            ))}
          </div>

          <div className="form-grid-2">
            {(style.displayMode || 'full') === 'chunks' && (
              <label className="field">
                <span>{tr('تعداد کلمه در هر تکه', 'Words per Chunk')}</span>
                <select
                  value={style.chunkWordCount || 3}
                  onChange={(e) => onUpdateStyle({ chunkWordCount: Number(e.target.value) })}
                >
                  <option value={2}>{tr('۲ کلمه (خیلی سریع — تیک‌تاک)', '2 words (Ultra-fast TikTok)')}</option>
                  <option value={3}>{tr('۳ کلمه (پیشنهادی ریلز/شورتس)', '3 words (Recommended Reels)')}</option>
                  <option value={4}>{tr('۴ کلمه (متعادل)', '4 words (Balanced)')}</option>
                </select>
              </label>
            )}

            <label className="field">
              <span>{tr('انیمیشن ورود هر خط / تکه', 'Cue Entrance Animation')}</span>
              <select
                value={style.animation || 'fade'}
                onChange={(e) => onUpdateStyle({ animation: e.target.value as SubtitleAnimation })}
              >
                <option value="none">{tr('بدون افکت (فوری)', 'None (Instant)')}</option>
                <option value="fade">{tr('محو نرم (Fade)', 'Smooth Fade')}</option>
                <option value="pop">{tr('پاپ بزرگ‌نمایی (ریلز)', 'Reels Pop Zoom')}</option>
                <option value="slide">{tr('اسلاید نرم از پایین', 'Slide Up')}</option>
              </select>
            </label>
          </div>
        </div>

        <div className="section-card">
          <div className="section-head compact">
            <Palette size={16} />
            <h3>{tr('استایل‌های آماده (سبک کپشنو — پیش‌نمایش زنده روی ویدیو)', 'Visual Presets (Live Preview on Video)')}</h3>
          </div>

          {/* Captiono + Capzy Category Tabs */}
          <div className="preset-cat-tabs">
            {(
              [
                ['all', tr('همه', 'All')],
                ['popular', tr('محبوب', 'Popular')],
                ['dynamic', tr('پویا ✨', 'Dynamic ✨')],
                ['glass', tr('شیشه‌ای', 'Glass')],
                ['frames', tr('قاب خلاقانه 🎨', 'Frames 🎨')],
                ['labels', tr('برچسب خاص', 'Labels')],
                ['saved', tr(`ذخیره‌شده (${savedTemplates.length})`, `Saved (${savedTemplates.length})`)],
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
                  placeholder={tr('نام قالب برند شما (مثلاً ریلز پیج من)...', 'Brand Kit name (e.g. My Reels Style)...')}
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const next = saveCustomStyleTemplate(newTemplateName || tr('قالب برند من', 'My Brand Kit'), style);
                    setSavedTemplates(next);
                    setNewTemplateName('');
                    flashSaved(tr('قالب استایل برند شما ذخیره شد!', 'Brand Kit saved!'));
                  }}
                >
                  {tr('ذخیره استایل فعلی', 'Save Current Style')}
                </button>
              </div>
              <div className="btn-row wrap">
                <button
                  type="button"
                  className="pill-btn"
                  disabled={!savedTemplates.length}
                  onClick={() => {
                    downloadTextSmart(exportBrandKitsJson(), 'zirnegar-brand-kits.json', 'application/json');
                    flashSaved(tr('فایل بکاپ استایل‌های برند ذخیره شد.', 'Brand Kits JSON exported.'));
                  }}
                >
                  <Download size={12} />
                  {tr('خروجی JSON استایل‌ها', 'Export JSON')}
                </button>
                <button type="button" className="pill-btn" onClick={() => kitImportRef.current?.click()}>
                  <Upload size={12} />
                  {tr('ورود JSON استایل‌ها', 'Import JSON')}
                </button>
                <input
                  ref={kitImportRef}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const res = importBrandKitsJson(await f.text());
                      setSavedTemplates(res.templates);
                      flashSaved(tr(`${res.added} قالب برند وارد شد!`, `Imported ${res.added} Brand Kits!`));
                    } catch {
                      flashSaved(tr('فایل JSON معتبر نیست.', 'Invalid Brand Kits JSON file.'));
                    }
                    e.target.value = '';
                  }}
                />
              </div>
              {savedTemplates.length === 0 ? (
                <div className="empty-mini">
                  {tr(
                    'هنوز قالب برندی ذخیره نکرده‌اید. تنظیمات دلخواه (فونت، رنگ، لوگو، نوار پیشرفت) را بچینید و ذخیره کنید.',
                    'No Brand Kits saved yet. Customize your font, colors, logo & progress bar, then save it here.'
                  )}
                </div>
              ) : (
                <div className="preset-grid">
                  {savedTemplates.map((tpl) => {
                    const isDef = defaultKitId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className={`preset-card ${isDef ? 'active' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => onUpdateStyle(tpl.style)}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                          <strong>{tpl.name}</strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                            <button
                              type="button"
                              className={`icon-btn-xs ${isDef ? 'active' : ''}`}
                              title={tr('تنظیم به عنوان استایل پیش‌فرض پروژه‌های جدید', 'Set as default Brand Kit for new projects')}
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextId = isDef ? '' : tpl.id;
                                setDefaultBrandKitId(nextId);
                                setDefaultKitIdState(nextId);
                                flashSaved(
                                  nextId
                                    ? tr(`«${tpl.name}» پیش‌فرض همه پروژه‌های جدید شد!`, `"${tpl.name}" is now your default Brand Kit!`)
                                    : tr('استایل پیش‌فرض لغو شد.', 'Default Brand Kit cleared.')
                                );
                              }}
                            >
                              <Star size={12} fill={isDef ? '#facc15' : 'none'} color={isDef ? '#ca8a04' : 'currentColor'} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSavedTemplates(deleteCustomStyleTemplate(tpl.id));
                                setDefaultKitIdState(getDefaultBrandKitId());
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                        <span>
                          {STYLE_PRESETS[tpl.style.preset]?.label || tpl.style.preset} • {tpl.style.fontFamily}
                          {isDef ? tr(' • ★ پیش‌فرض', ' • ★ Default') : ''}
                        </span>
                      </div>
                    );
                  })}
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
                      <strong className="preset-visual-name">{isEn ? pid.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : p.label}</strong>
                    </button>
                  );
                })}
            </div>
          )}

          {style.preset === 'whatsapp-notif' && (
            <label className="field" style={{ marginTop: 10 }}>
              <span>{tr('نام فرستنده در کارت نوتیفیکیشن واتساپ', 'Sender Name on WhatsApp Notification')}</span>
              <input
                type="text"
                dir="auto"
                placeholder="WhatsApp"
                value={style.notifSender || ''}
                onChange={(e) => onUpdateStyle({ notifSender: e.target.value })}
              />
            </label>
          )}
        </div>

        {/* Captiono-style Magic Split: Hook vs Rest */}
        <div className="section-card">
          <div className="section-head compact">
            <Wand2 size={16} />
            <h3>{tr('استایل متفاوت قلاب شروع (Magic Split)', 'Magic Split — Hook vs. Rest Styling')}</h3>
          </div>
          <p className="muted-hint" style={{ margin: '0 0 8px' }}>
            {tr(
              'چند ثانیه اول ویدیو (Hook) را با یک استایل پرانرژی متفاوت نشان بده تا مخاطب در ریلز مکث کند، سپس بقیه ویدیو با استایل اصلی پخش شود.',
              'Style the opening hook seconds with a bold preset to stop viewers scrolling, then switch to your main style automatically.'
            )}
          </p>
          <div className="form-grid-2">
            <label className="field">
              <span>{tr('مدت زمان قلاب شروع (ثانیه)', 'Hook Duration (Seconds)')}</span>
              <select
                value={style.hookEndSec || 0}
                onChange={(e) => onUpdateStyle({ hookEndSec: Number(e.target.value) })}
              >
                <option value={0}>{tr('خاموش (یک استایل برای کل ویدیو)', 'Off (Single style for entire video)')}</option>
                <option value={3}>{tr('۳ ثانیه اول', 'First 3 seconds')}</option>
                <option value={5}>{tr('۵ ثانیه اول (پیشنهادی ریلز)', 'First 5 seconds (Reels Recommended)')}</option>
                <option value={8}>{tr('۸ ثانیه اول', 'First 8 seconds')}</option>
                <option value={12}>{tr('۱۲ ثانیه اول', 'First 12 seconds')}</option>
              </select>
            </label>
            <label className="field">
              <span>{tr('استایل ثانیه‌های قلاب (Hook)', 'Hook Style Preset')}</span>
              <select
                value={style.hookPreset || 'viral-yellow-pop'}
                disabled={!style.hookEndSec}
                onChange={(e) => onUpdateStyle({ hookPreset: e.target.value as StylePresetId })}
              >
                {(Object.keys(STYLE_PRESETS) as StylePresetId[]).map((pid) => (
                  <option key={pid} value={pid}>
                    {isEn ? pid.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : STYLE_PRESETS[pid].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
          </>
        )}

        {/* Captiono-style Offline Audio FX: Caption SFX + Voice Denoise */}
        {styleSub === 'effects' && (
        <div className="section-card">
          <div className="section-head compact">
            <Volume2 size={16} />
            <h3>{tr('صدا و افکت صوتی زیرنویس (۱۰۰٪ آفلاین)', 'Voice Denoise & Caption SFX (100% Offline)')}</h3>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={Boolean(style.voiceDenoise)}
              onChange={(e) => onUpdateStyle({ voiceDenoise: e.target.checked })}
            />
            <span>{tr('حذف نویز محیط + تقویت شفافیت صدا (Voice Enhance DSP در خروجی MP4)', 'Voice Denoise & Clarity Enhance DSP (baked into MP4)')}</span>
          </label>
          <div className="form-grid-2" style={{ marginTop: 8 }}>
            <label className="field">
              <span>{tr('افکت صوتی ورود زیرنویس (Caption SFX)', 'Caption Entrance Sound Effect')}</span>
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
                    {isEn ? opt.id.toUpperCase() : opt.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <span>{tr('تست افکت صوتی', 'Test SFX')}</span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={!style.captionSfx || style.captionSfx === 'none'}
                onClick={() => playCaptionSfxPreview(style.captionSfx || 'none', style.sfxVolume ?? 0.35)}
              >
                <Volume2 size={14} />
                {tr('پخش تست صدا', 'Play Preview')}
              </button>
            </div>
          </div>
          {style.captionSfx && style.captionSfx !== 'none' && (
            <label className="range-field">
              <div>
                <span>{tr('بلندی صدای افکت', 'SFX Volume')}</span>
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
        )}

        {/* Captiono-style Top Pinned Hook Title Label */}
        {styleSub === 'brand' && (
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>{tr('برچسب عنوان ثابت بالای ویدیو (تیتر قلاب ریلز)', 'Pinned Top Header Label (Reels Hook Title)')}</h3>
          </div>
          <div className="form-grid-2">
            <label className="field">
              <span>{tr('متن تیتر بالا (اختیاری)', 'Top Label Text (Optional)')}</span>
              <input
                type="text"
                dir="auto"
                placeholder={tr('مثلاً: اضافه کردن قالب حرفه‌ای...', 'e.g. 3 Tips You Need Today...')}
                value={style.topLabelText || ''}
                onChange={(e) => onUpdateStyle({ topLabelText: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr('استایل برچسب بالا', 'Top Label Style')}</span>
              <select
                value={style.topLabelStyle || 'glass'}
                onChange={(e) => onUpdateStyle({ topLabelStyle: e.target.value as TopLabelStyle })}
              >
                <option value="glass">{tr('شیشه‌ای مات (Glass)', 'Frosted Glass')}</option>
                <option value="dark">{tr('مشکی کلاسیک', 'Classic Dark')}</option>
                <option value="gradient">{tr('گرادیان رنگی', 'Color Gradient')}</option>
                <option value="gold">{tr('برچسب طلایی لوکس', 'Luxury Gold')}</option>
                <option value="neon">{tr('شیشه نئون درخشان', 'Neon Glow')}</option>
              </select>
            </label>
          </div>
        </div>
        )}

        {styleSub === 'typo' && (
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>{tr('فونت فارسی، آپلود فونت دلخواه، رنگ و جایگاه', 'Fonts, Custom Font Upload, Colors & Position')}</h3>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span>{tr('فونت زیرنویس', 'Subtitle Font')}</span>
              <select
                value={style.fontFamily}
                onChange={(e) => onUpdateStyle({ fontFamily: e.target.value })}
              >
                <optgroup label={tr('فونت‌های فارسی آفلاین', 'Built-in Offline Fonts')}>
                  {BUILTIN_FONTS.map((f) => (
                    <option key={f.family} value={f.family}>
                      {isEn ? f.family : f.label}
                    </option>
                  ))}
                </optgroup>
                {customFonts.length > 0 && (
                  <optgroup label={tr('فونت‌های آپلودی شما', 'Your Uploaded Fonts')}>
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
              <span>{tr('ضخامت فونت', 'Font Weight')}</span>
              <select
                value={style.fontWeight}
                onChange={(e) => onUpdateStyle({ fontWeight: Number(e.target.value) as 500 | 700 | 800 })}
              >
                <option value={500}>{tr('متوسط (Medium)', 'Medium (500)')}</option>
                <option value={700}>{tr('ضخیم (Bold)', 'Bold (700)')}</option>
                <option value={800}>{tr('خیلی ضخیم (ExtraBold)', 'ExtraBold (800)')}</option>
              </select>
            </label>
          </div>

          <div className="btn-row wrap">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => fontInputRef.current?.click()}>
              <Upload size={13} />
              {tr('آپلود فونت دلخواه (.ttf / .woff2 / .otf)', 'Upload Custom Font (.ttf / .woff2 / .otf)')}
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
              <span>{tr('اندازه فونت', 'Font Size')}</span>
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
              <span>{tr('ارتفاع از پایین کادر', 'Vertical Position (from bottom)')}</span>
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

          {/* Capzy-style Alignment + Rich Text (Italic/Underline/Strikethrough) + Rotation */}
          <div className="align-rich-bar">
            <div className="seg-group" title={tr('تراز متن زیرنویس', 'Text Alignment')}>
              {(['right', 'center', 'left'] as SubtitleTextAlign[]).map((al) => (
                <button
                  key={al}
                  type="button"
                  className={(style.textAlign || 'center') === al ? 'active' : ''}
                  onClick={() => onUpdateStyle({ textAlign: al })}
                >
                  {al === 'right' ? <AlignRight size={14} /> : al === 'center' ? <AlignCenter size={14} /> : <AlignLeft size={14} />}
                </button>
              ))}
            </div>

            <div className="seg-group" title={tr('فرمت‌دهی متن', 'Rich Text Style')}>
              <button
                type="button"
                className={style.italic ? 'active' : ''}
                onClick={() => onUpdateStyle({ italic: !style.italic })}
                title={tr('کج (Italic)', 'Italic')}
              >
                <Italic size={14} />
              </button>
              <button
                type="button"
                className={style.underline ? 'active' : ''}
                onClick={() => onUpdateStyle({ underline: !style.underline })}
                title={tr('زیرخط (Underline)', 'Underline')}
              >
                <Underline size={14} />
              </button>
              <button
                type="button"
                className={style.strikethrough ? 'active' : ''}
                onClick={() => onUpdateStyle({ strikethrough: !style.strikethrough })}
                title={tr('خط‌خورده (Strikethrough)', 'Strikethrough')}
              >
                <Strikethrough size={14} />
              </button>
            </div>
          </div>

          <label className="range-field">
            <div>
              <span>{tr('چرخش زاویه زیرنویس (Rotation)', 'Text Rotation Angle')}</span>
              <strong>{style.rotationDeg || 0}°</strong>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={1}
              value={style.rotationDeg || 0}
              onChange={(e) => onUpdateStyle({ rotationDeg: Number(e.target.value) })}
            />
          </label>

          {/* 1-Click Trendy Color Palette Swatches */}
          <div className="field">
            <span>{tr('پالت رنگ‌های ترند (تک‌کلیک)', 'Trendy Color Palettes (1-Click)')}</span>
            <div className="color-swatch-row">
              {COLOR_PALETTE_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  className="palette-pill"
                  onClick={() =>
                    onUpdateStyle({
                      textColor: sw.textColor,
                      highlightColor: sw.highlightColor,
                      outlineColor: sw.outlineColor,
                    })
                  }
                  title={isEn ? sw.labelEn : sw.labelFa}
                >
                  <span className="pal-dot" style={{ background: sw.textColor, borderColor: sw.outlineColor }} />
                  <span className="pal-dot" style={{ background: sw.highlightColor }} />
                  <span>{isEn ? sw.labelEn : sw.labelFa}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="color-row">
            <label className="color-chip">
              <span>{tr('رنگ متن اصلی', 'Primary Text')}</span>
              <input
                type="color"
                value={style.textColor}
                onChange={(e) => onUpdateStyle({ textColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>{tr('رنگ خط دوم (دوزبانه)', 'Secondary Line')}</span>
              <input
                type="color"
                value={style.secondaryColor}
                onChange={(e) => onUpdateStyle({ secondaryColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>{tr('رنگ دورخط', 'Outline')}</span>
              <input
                type="color"
                value={style.outlineColor}
                onChange={(e) => onUpdateStyle({ outlineColor: e.target.value })}
              />
            </label>
            <label className="color-chip">
              <span>{tr('رنگ کادر', 'Box Color')}</span>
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
                <span>{tr('ضخامت دورخط', 'Outline Width')}</span>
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
                <span>{tr('سایه متن', 'Drop Shadow')}</span>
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
                <span>{tr('فاصله بین خطوط', 'Line Height')}</span>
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
                <span>{tr('شفافیت متن', 'Text Opacity')}</span>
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
              <span>{tr('فاصله حروف (Letter Spacing)', 'Letter Spacing')}</span>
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
              <span>{tr('کادر پس‌زمینه پشت زیرنویس', 'Subtitle Background Box')}</span>
            </label>

            <label className="switch-label">
              <input
                type="checkbox"
                checked={style.karaokeHighlight}
                onChange={(e) => onUpdateStyle({ karaokeHighlight: e.target.checked })}
              />
              <span>{tr('هایلایت کلمه فعال (کارائوکه)', 'Active Word Karaoke Highlight')}</span>
            </label>
          </div>

          {style.boxEnabled && (
            <div className="form-grid-2">
              <label className="range-field">
                <div>
                  <span>{tr('شفافیت کادر', 'Box Opacity')}</span>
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
                  <span>{tr('گردی گوشه کادر', 'Box Corner Radius')}</span>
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
                <span>{tr('رنگ کلمه فعال (کارائوکه)', 'Highlight / Active Color')}</span>
                <input
                  type="color"
                  value={style.highlightColor}
                  onChange={(e) => onUpdateStyle({ highlightColor: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
        )}

        {styleSub === 'brand' && (
        <div className="section-card">
          <div className="section-head compact">
            <Film size={16} />
            <h3>{tr('لوگوی PNG، واترمارک، نوار پیشرفت و زوم خودکار', 'PNG Logo, Watermark, Progress Bar & Auto Zoom')}</h3>
          </div>
          <div className="form-grid-2">
            <label className="field">
              <span>{tr('متن واترمارک (مثلاً @MyChannel)', 'Watermark Text (e.g. @MyChannel)')}</span>
              <input
                type="text"
                dir="auto"
                placeholder="@Zirnegar"
                value={style.watermarkText}
                onChange={(e) => onUpdateStyle({ watermarkText: e.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr('جایگاه واترمارک', 'Watermark Position')}</span>
              <select
                value={style.watermarkPosition}
                onChange={(e) =>
                  onUpdateStyle({
                    watermarkPosition: e.target.value as SubtitleStyleConfig['watermarkPosition'],
                  })
                }
              >
                <option value="top-left">{tr('بالا چپ', 'Top Left')}</option>
                <option value="top-right">{tr('بالا راست', 'Top Right')}</option>
                <option value="bottom-left">{tr('پایین چپ', 'Bottom Left')}</option>
                <option value="bottom-right">{tr('پایین راست', 'Bottom Right')}</option>
              </select>
            </label>
          </div>

          {/* PNG Brand Logo Overlay */}
          <div className="trim-box" style={{ marginTop: 8 }}>
            <div className="progress-meta">
              <span>
                <ImageIcon size={13} style={{ verticalAlign: 'middle' }} /> {tr('لوگوی تصویری پیج (PNG شفاف):', 'Brand PNG Logo Overlay:')}
              </span>
              {style.logoDataUrl && (
                <img src={style.logoDataUrl} alt="logo" style={{ height: 26, borderRadius: 4, objectFit: 'contain' }} />
              )}
            </div>
            <div className="btn-row wrap" style={{ marginTop: 6 }}>
              <button type="button" className="pill-btn" onClick={() => logoInputRef.current?.click()}>
                <Upload size={12} />
                {style.logoDataUrl ? tr('تعویض لوگو', 'Change Logo') : tr('آپلود لوگوی PNG', 'Upload PNG Logo')}
              </button>
              {style.logoDataUrl && (
                <button type="button" className="pill-btn warn-pill" onClick={() => onUpdateStyle({ logoDataUrl: undefined })}>
                  <Trash2 size={12} />
                  {tr('حذف لوگو', 'Remove')}
                </button>
              )}
            </div>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const dataUrl = await resizeImageToDataUrl(f, 320);
                  onUpdateStyle({ logoDataUrl: dataUrl });
                  flashSaved(tr('لوگوی PNG با موفقیت اضافه شد!', 'PNG Logo added!'));
                } catch {
                  flashSaved(tr('خطا در خواندن فایل لوگو', 'Failed to read logo image'));
                }
                e.target.value = '';
              }}
            />
            {style.logoDataUrl && (
              <div className="form-grid-2" style={{ marginTop: 8 }}>
                <label className="field">
                  <span>{tr('جایگاه لوگو', 'Logo Corner')}</span>
                  <select
                    value={style.logoPosition || 'top-right'}
                    onChange={(e) =>
                      onUpdateStyle({ logoPosition: e.target.value as SubtitleStyleConfig['logoPosition'] })
                    }
                  >
                    <option value="top-right">{tr('بالا راست', 'Top Right')}</option>
                    <option value="top-left">{tr('بالا چپ', 'Top Left')}</option>
                    <option value="bottom-right">{tr('پایین راست', 'Bottom Right')}</option>
                    <option value="bottom-left">{tr('پایین چپ', 'Bottom Left')}</option>
                  </select>
                </label>
                <label className="range-field">
                  <div>
                    <span>{tr('اندازه لوگو', 'Logo Size')}</span>
                    <strong>{style.logoSizePct || 12}%</strong>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={24}
                    step={1}
                    value={style.logoSizePct || 12}
                    onChange={(e) => onUpdateStyle({ logoSizePct: Number(e.target.value) })}
                  />
                </label>
                <label className="range-field" style={{ gridColumn: '1 / -1' }}>
                  <div>
                    <span>{tr('شفافیت لوگو', 'Logo Opacity')}</span>
                    <strong>{Math.round((style.logoOpacity ?? 0.9) * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={style.logoOpacity ?? 0.9}
                    onChange={(e) => onUpdateStyle({ logoOpacity: Number(e.target.value) })}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Video Progress Bar Overlay */}
          <div className="toggle-row" style={{ marginTop: 8 }}>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={Boolean(style.progressBarEnabled)}
                onChange={(e) => onUpdateStyle({ progressBarEnabled: e.target.checked })}
              />
              <span>{tr('نوار پیشرفت رنگی ویدیو (Progress Bar — عالی برای ریلز)', 'Animated Video Progress Bar Overlay')}</span>
            </label>
          </div>
          {style.progressBarEnabled && (
            <div className="form-grid-2" style={{ marginTop: 6 }}>
              <label className="field">
                <span>{tr('محل نوار پیشرفت', 'Bar Position')}</span>
                <select
                  value={style.progressBarPosition || 'bottom'}
                  onChange={(e) => onUpdateStyle({ progressBarPosition: e.target.value as 'top' | 'bottom' })}
                >
                  <option value="bottom">{tr('پایین ویدیو', 'Bottom Edge')}</option>
                  <option value="top">{tr('بالای ویدیو', 'Top Edge')}</option>
                </select>
              </label>
              <label className="color-chip">
                <span>{tr('رنگ نوار', 'Bar Color')}</span>
                <input
                  type="color"
                  value={style.progressBarColor || style.highlightColor || '#facc15'}
                  onChange={(e) => onUpdateStyle({ progressBarColor: e.target.value })}
                />
              </label>
            </div>
          )}

          {/* Auto Dynamic Punch-in Zoom */}
          <div className="toggle-row" style={{ marginTop: 8 }}>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={Boolean(style.autoZoomEnabled)}
                onChange={(e) => onUpdateStyle({ autoZoomEnabled: e.target.checked })}
              />
              <span>
                <ZoomIn size={13} style={{ verticalAlign: 'middle', marginInlineEnd: 4 }} />
                {tr('زوم نرم خودکار روی قلاب و کلمات مهم (Auto Punch-in Zoom)', 'Auto Punch-in Zoom on Hook & Highlighted Cues')}
              </span>
            </label>
          </div>
          {style.autoZoomEnabled && (
            <label className="range-field" style={{ marginTop: 6 }}>
              <div>
                <span>{tr('میزان بزرگ‌نمایی زوم خودکار', 'Zoom Intensity')}</span>
                <strong>{Math.round(((style.autoZoomIntensity || 1.09) - 1) * 100)}%</strong>
              </div>
              <input
                type="range"
                min={1.04}
                max={1.16}
                step={0.01}
                value={style.autoZoomIntensity || 1.09}
                onChange={(e) => onUpdateStyle({ autoZoomIntensity: Number(e.target.value) })}
              />
            </label>
          )}
        </div>
        )}

        {/* Video Color Grading & Cinematic Looks */}
        {styleSub === 'effects' && project.isVideo && (
          <div className="section-card">
            <div className="section-head compact">
              <Palette size={16} />
              <h3>{tr('فیلتر رنگ و نور سینمایی ویدیو (زنده + خروجی MP4)', 'Cinematic Video Color Looks (Live + MP4)')}</h3>
            </div>
            <div className="btn-row wrap">
              {VIDEO_COLOR_FILTERS.map((flt) => (
                <button
                  key={flt.id}
                  type="button"
                  className={`pill-btn ${(style.colorFilter || 'none') === flt.id ? 'active' : ''}`}
                  onClick={() => onUpdateStyle({ colorFilter: flt.id as VideoColorFilterId })}
                >
                  {isEn ? flt.labelEn : flt.labelFa}
                </button>
              ))}
            </div>
            <div className="form-grid-2" style={{ marginTop: 6 }}>
              <label className="range-field">
                <div>
                  <span>{tr('روشنایی', 'Brightness')}</span>
                  <strong>{Math.round((style.filterBrightness ?? 1) * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.3}
                  step={0.02}
                  value={style.filterBrightness ?? 1}
                  onChange={(e) => onUpdateStyle({ filterBrightness: Number(e.target.value) })}
                />
              </label>
              <label className="range-field">
                <div>
                  <span>{tr('کنتراست', 'Contrast')}</span>
                  <strong>{Math.round((style.filterContrast ?? 1) * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.02}
                  value={style.filterContrast ?? 1}
                  onChange={(e) => onUpdateStyle({ filterContrast: Number(e.target.value) })}
                />
              </label>
              <label className="range-field" style={{ gridColumn: '1 / -1' }}>
                <div>
                  <span>{tr('غلظت رنگ (Saturation)', 'Saturation')}</span>
                  <strong>{Math.round((style.filterSaturation ?? 1) * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.6}
                  step={0.04}
                  value={style.filterSaturation ?? 1}
                  onChange={(e) => onUpdateStyle({ filterSaturation: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
        )}

        {/* Blur Mask Over Old Hardsubs (ideal for translating foreign Reels!) */}
        {styleSub === 'effects' && project.isVideo && (
          <div className="section-card">
            <div className="section-head compact">
              <Sparkles size={16} />
              <h3>{tr('محو کردن زیرنویس قبلی ویدیو (Blur Mask — مخصوص ترجمه ریلز خارجی)', 'Blur Mask Over Existing Hardsubs')}</h3>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={Boolean(style.blurMaskEnabled)}
                onChange={(e) => onUpdateStyle({ blurMaskEnabled: e.target.checked })}
              />
              <span>{tr('فعال‌سازی نوار تارکننده پشت زیرنویس فارسی (محو زیرنویس انگلیسی قبلی)', 'Enable blur/cover strip to hide existing burned-in subtitles')}</span>
            </label>
            {style.blurMaskEnabled && (
              <div className="form-grid-2" style={{ marginTop: 8 }}>
                <label className="field">
                  <span>{tr('نوع پوشش', 'Mask Style')}</span>
                  <select
                    value={style.blurMaskMode || 'blur'}
                    onChange={(e) =>
                      onUpdateStyle({ blurMaskMode: e.target.value as 'blur' | 'dark-blur' | 'solid' })
                    }
                  >
                    <option value="blur">{tr('شیشه‌ای تار (Blur)', 'Frosted Blur')}</option>
                    <option value="dark-blur">{tr('تار + تیره (بهترین خوانایی)', 'Dark Frosted Blur (Best Contrast)')}</option>
                    <option value="solid">{tr('نوار مشکی یکدست', 'Solid Dark Band')}</option>
                  </select>
                </label>
                <label className="range-field">
                  <div>
                    <span>{tr('شدت تارشدگی', 'Blur Strength')}</span>
                    <strong>{style.blurMaskStrength || 16}px</strong>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={30}
                    step={2}
                    value={style.blurMaskStrength || 16}
                    onChange={(e) => onUpdateStyle({ blurMaskStrength: Number(e.target.value) })}
                  />
                </label>
                <label className="range-field">
                  <div>
                    <span>{tr('موقعیت عمودی نوار (از پایین)', 'Mask Position (from bottom)')}</span>
                    <strong>{style.blurMaskYPct ?? 10}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={1}
                    value={style.blurMaskYPct ?? 10}
                    onChange={(e) => onUpdateStyle({ blurMaskYPct: Number(e.target.value) })}
                  />
                </label>
                <label className="range-field">
                  <div>
                    <span>{tr('ارتفاع نوار پوشاننده', 'Mask Height')}</span>
                    <strong>{style.blurMaskHeightPct || 14}%</strong>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={34}
                    step={1}
                    value={style.blurMaskHeightPct || 14}
                    onChange={(e) => onUpdateStyle({ blurMaskHeightPct: Number(e.target.value) })}
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {/* Animated Branded Outro CTA End-Card */}
        {styleSub === 'brand' && (
        <div className="section-card">
          <div className="section-head compact">
            <Sparkles size={16} />
            <h3>{tr('کارت پایان ویدیو (Outro CTA — مثل «فالو و سیو یادت نره!»)', 'Branded Outro CTA End-Card')}</h3>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={Boolean(style.outroEnabled)}
              onChange={(e) => onUpdateStyle({ outroEnabled: e.target.checked })}
            />
            <span>{tr('افزودن کارت انیمیشنی پایان ویدیو به خروجی MP4', 'Append animated CTA end-card to exported MP4')}</span>
          </label>
          {style.outroEnabled && (
            <div className="form-grid-2" style={{ marginTop: 8 }}>
              <label className="field">
                <span>{tr('متن دعوت به اقدام (CTA)', 'Outro Headline')}</span>
                <input
                  type="text"
                  dir="auto"
                  placeholder={tr('فالو و سیو یادت نره! ❤️', 'Follow & Save for later! ❤️')}
                  value={style.outroTitle ?? ''}
                  onChange={(e) => onUpdateStyle({ outroTitle: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{tr('آیدی پیج / زیرعنوان', 'Channel Handle / Subtitle')}</span>
                <input
                  type="text"
                  dir="auto"
                  placeholder={style.watermarkText || '@MyPage'}
                  value={style.outroSubtitle ?? ''}
                  onChange={(e) => onUpdateStyle({ outroSubtitle: e.target.value })}
                />
              </label>
              <label className="range-field" style={{ gridColumn: '1 / -1' }}>
                <div>
                  <span>{tr('مدت نمایش کارت پایان', 'Outro Duration')}</span>
                  <strong>{(style.outroDurationSec ?? 2.5).toFixed(1)}s</strong>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={4.5}
                  step={0.5}
                  value={style.outroDurationSec ?? 2.5}
                  onChange={(e) => onUpdateStyle({ outroDurationSec: Number(e.target.value) })}
                />
              </label>
            </div>
          )}
        </div>
        )}

        {/* Podcast / Audiogram Background Theme (for audio-only projects) */}
        {styleSub === 'effects' && !project.isVideo && (
          <div className="section-card highlight-card">
            <div className="section-head compact">
              <Music size={16} />
              <h3>{tr('طراحی ویدیوی پادکست (Audiogram — مخصوص فایل صوتی)', 'Podcast Audiogram Style (Audio-to-Video)')}</h3>
            </div>
            <div className="btn-row wrap">
              {(
                [
                  ['indigo', tr('نیلی استودیو', 'Indigo Studio')],
                  ['sunset', tr('غروب گرم', 'Warm Sunset')],
                  ['emerald', tr('زمردی', 'Emerald')],
                  ['rose', tr('رز نئون', 'Rose Neon')],
                  ['obsidian', tr('مشکی مینیمال', 'Minimal Dark')],
                ] as const
              ).map(([tid, lbl]) => (
                <button
                  key={tid}
                  type="button"
                  className={`pill-btn ${(style.audiogramTheme || 'indigo') === tid ? 'active' : ''}`}
                  onClick={() => onUpdateStyle({ audiogramTheme: tid })}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="btn-row wrap">
              <button type="button" className="pill-btn" onClick={() => audiogramBgRef.current?.click()}>
                <ImageIcon size={12} />
                {style.audiogramBgDataUrl ? tr('تعویض عکس پس‌زمینه پادکست', 'Change Cover Image') : tr('انتخاب عکس پس‌زمینه دلخواه', 'Upload Cover Image')}
              </button>
              {style.audiogramBgDataUrl && (
                <button type="button" className="pill-btn warn-pill" onClick={() => onUpdateStyle({ audiogramBgDataUrl: undefined })}>
                  <Trash2 size={12} />
                  {tr('حذف عکس', 'Remove')}
                </button>
              )}
              <input
                ref={audiogramBgRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const dataUrl = await resizeImageToDataUrl(f, 1080);
                    onUpdateStyle({ audiogramBgDataUrl: dataUrl });
                    flashSaved(tr('عکس پس‌زمینه پادکست اعمال شد!', 'Podcast cover image applied!'));
                  } catch {
                    // ignore
                  }
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        )}

        {savedMsg && <div className="inline-toast success">{savedMsg}</div>}
      </div>
    );
  }

  // Export & Hardsub Panel
  const maxDur = Math.max(1, project.durationSec || 60);
  const effEnd = trimEndSec > 0 ? trimEndSec : maxDur;

  return (
    <div className="panel-body">
      <div className="subtab-bar" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} role="tablist">
        {(
          [
            ['video', tr('ساخت ویدیو MP4', 'Render MP4')],
            ['files', tr('فایل SRT و استیکر', 'SRT & Stickers')],
            ['viral', tr('کلیپ وایرال و پست', 'Viral & Post')],
          ] as const
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={exportSub === id}
            className={`subtab-btn ${exportSub === id ? 'active' : ''}`}
            onClick={() => setExportSub(id)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {exportSub === 'video' && (
      <div className="section-card highlight-card">
        <div className="section-head">
          <Video size={18} />
          <div>
            <h3>{tr('چسباندن دائمی زیرنویس روی ویدیو (Hardsub آفلاین)', 'Burn Hardsub into Video (100% Offline MP4)')}</h3>
            <p>{tr('پشتیبانی از موتور سریع WebCodecs با خروجی MP4 واقعی (H.264+AAC) و برش بازهٔ دلخواه.', 'Fast WebCodecs H.264+AAC MP4 encoder with trim range, voice denoise, SFX & Fit/Fill framing.')}</p>
          </div>
        </div>

        {/* Trim Video Range */}
        {project.isVideo && project.durationSec > 1 && (
          <div className="trim-box">
            <div className="progress-meta">
              <span>
                <Scissors size={13} style={{ verticalAlign: 'middle' }} /> {tr('برش بازهٔ خروجی (Trim):', 'Trim Export Range:')}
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
                {tr(`شروع برش = الان (${formatShortTime(currentTime)})`, `Set Start = Now (${formatShortTime(currentTime)})`)}
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => onTrimChange(Math.min(trimStartSec, Math.max(0, currentTime - 1)), Number(currentTime.toFixed(1)))}
              >
                {tr('پایان برش = الان', 'Set End = Now')}
              </button>
              {(trimStartSec > 0 || (trimEndSec > 0 && trimEndSec < maxDur)) && (
                <button type="button" className="pill-btn" onClick={() => onTrimChange(0, 0)}>
                  {tr('کل ویدیو', 'Full Video')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Auto Jump-Cut Silence Removal */}
        {project.cues.length > 0 && (
          <div className="trim-box">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={jumpCutEnabled}
                onChange={(e) => onJumpCutChange(e.target.checked, jumpCutThresholdSec)}
                disabled={burning}
              />
              <span>
                <Scissors size={13} style={{ verticalAlign: 'middle', marginInlineEnd: 4 }} />
                {tr('حذف خودکار سکوت‌ها و مکث‌ها (Auto Jump-Cut — ریتم سریع ریلز)', 'Auto Jump-Cut Silence Removal (Tight Reels Pacing)')}
              </span>
            </label>
            {jumpCutEnabled && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="btn-row wrap">
                  {(
                    [
                      [0.45, tr('خیلی سریع (۰.۴۵ ثانیه)', 'Aggressive (0.45s)')],
                      [0.65, tr('استاندارد ریلز (۰.۶۵ ثانیه)', 'Standard Reels (0.65s)')],
                      [0.95, tr('طبیعی (۰.۹۵ ثانیه)', 'Natural (0.95s)')],
                    ] as const
                  ).map(([thr, lbl]) => (
                    <button
                      key={thr}
                      type="button"
                      className={`pill-btn ${Math.abs(jumpCutThresholdSec - thr) < 0.05 ? 'active' : ''}`}
                      onClick={() => onJumpCutChange(true, thr)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <span className="muted-p" style={{ fontSize: 12 }}>
                  {jumpCutPreview.savedSec >= 0.25
                    ? tr(
                        `✂️ ${jumpCutPreview.savedSec.toFixed(1)} ثانیه سکوت حذف می‌شود (${formatShortTime(jumpCutPreview.originalDurationSec)} ← ${formatShortTime(jumpCutPreview.outputDurationSec)})`,
                        `✂️ Removes ${jumpCutPreview.savedSec.toFixed(1)}s of silence (${formatShortTime(jumpCutPreview.originalDurationSec)} → ${formatShortTime(jumpCutPreview.outputDurationSec)})`
                      )
                    : tr('سکوت طولانی قابل حذفی در این ویدیو پیدا نشد.', 'No long silent pauses found in this clip.')}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="field">
          <span>
            <Languages size={13} style={{ verticalAlign: 'middle' }} /> {tr('ترجمه قبل از چسباندن (اختیاری)', 'Translate Before Burning (Optional)')}
          </span>
          <select
            value={burnTranslateMode}
            onChange={(e) => setBurnTranslateMode(e.target.value as 'none' | 'translate' | 'bilingual')}
            disabled={burning}
          >
            <option value="none">{tr('همین زیرنویس فعلی را مستقیم بچسبان', 'Burn current subtitles directly')}</option>
            <option value="translate">{tr('ابتدا با TinyTranslate ترجمه کن، بعد بچسبان', 'Translate with TinyTranslate first, then burn')}</option>
            <option value="bilingual">{tr('ابتدا زیرنویس دوزبانه بساز، بعد بچسبان', 'Create bilingual subtitles first, then burn')}</option>
          </select>
        </div>

        {burnTranslateMode !== 'none' && (
          <div className="field">
            <span>{tr('زبان مقصد ترجمه قبل از چسباندن', 'Target Translation Language')}</span>
            <select value={burnTargetLang} onChange={(e) => setBurnTargetLang(e.target.value)} disabled={burning}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {isEn ? `${l.nameEn} (${l.nativeName})` : `${l.nameFa} (${l.nativeName})`}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-grid-2">
          <label className="field">
            <span>
              <Zap size={12} style={{ verticalAlign: 'middle' }} /> {tr('موتور رندر ویدیو', 'Video Render Engine')}
            </span>
            <select
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as HardsubEngineMode)}
              disabled={burning}
            >
              <option value="auto-mp4" disabled={!isWebCodecsMp4Supported()}>
                {tr('رندر سریع MP4 واقعی (WebCodecs H.264)', 'Fast Native MP4 (WebCodecs H.264)')}
              </option>
              <option value="compat">{tr('رندر سازگار لحظه‌ای (MediaRecorder)', 'Compatible Realtime (MediaRecorder)')}</option>
            </select>
          </label>

          <label className="field">
            <span>{tr('نسبت تصویر خروجی', 'Output Aspect Ratio')}</span>
            <select
              value={aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as AspectRatioMode)}
              disabled={burning}
            >
              <option value="original">{tr('ابعاد اصلی ویدیو', 'Original Video Size')}</option>
              <option value="9:16">{tr('عمودی 9:16 (ریلز / شورتس + پس‌زمینه مات)', 'Vertical 9:16 (Reels / Shorts)')}</option>
              <option value="1:1">{tr('مربع 1:1 (پست اینستاگرام)', 'Square 1:1 (Instagram Feed)')}</option>
              <option value="16:9">{tr('افقی 16:9 (یوتیوب)', 'Landscape 16:9 (YouTube)')}</option>
            </select>
          </label>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span>{tr('کیفیت کدگذاری ویدیو', 'Video Quality / Bitrate')}</span>
            <select value={bitrate} onChange={(e) => setBitrate(e.target.value as HardsubBitrate)} disabled={burning}>
              <option value="compact">{tr('فشرده — حجم کم (2 Mbps)', 'Compact — Small File (2 Mbps)')}</option>
              <option value="standard">{tr('استاندارد — متعادل (4 Mbps)', 'Standard — Balanced (4 Mbps)')}</option>
              <option value="high">{tr('عالی — کیفیت بالا (8 Mbps)', 'High Quality (8 Mbps)')}</option>
            </select>
          </label>

          <label className="field">
            <span>{tr('سرعت خروجی ویدیو و صدا (Speed)', 'Export Video & Audio Speed')}</span>
            <select value={exportSpeed} onChange={(e) => setExportSpeed(Number(e.target.value))} disabled={burning}>
              <option value={0.85}>{tr('۰.۸۵× (کمی آرام‌تر)', '0.85× (Slightly Slower)')}</option>
              <option value={1}>{tr('۱.۰× (سرعت عادی)', '1.0× (Normal Speed)')}</option>
              <option value={1.15}>{tr('۱.۱۵× (پرانرژی ریلز — پیشنهادی)', '1.15× (Punchy Reels)')}</option>
              <option value={1.25}>{tr('۱.۲۵× (تند و روان)', '1.25× (Fast Paced)')}</option>
              <option value={1.5}>{tr('۱.۵× (خیلی سریع)', '1.5× (Turbo)')}</option>
            </select>
          </label>

          {aspectRatio !== 'original' && (
            <label className="field">
              <span>{tr('حالت کادر ویدیو (Fit / Fill)', 'Canvas Framing (Fit / Fill)')}</span>
              <select
                value={canvasFitMode}
                onChange={(e) => onCanvasFitModeChange(e.target.value as CanvasFitMode)}
                disabled={burning}
              >
                <option value="fit-blur">{tr('فیت کامل + پس‌زمینه مات (Fit)', 'Fit with Blurred Background')}</option>
                <option value="fill-crop">{tr('پرکردن تمام کادر بدون حاشیه (Fill)', 'Fill Full Frame (Center Crop)')}</option>
              </select>
            </label>
          )}
        </div>

        {/* Capzy-style Offline Audio Mixer + Background Music + Auto Ducking */}
        <div className="trim-box">
          <div className="progress-meta">
            <span>
              <Volume2 size={13} style={{ verticalAlign: 'middle' }} />{' '}
              {tr('میکسر صدا و موزیک پس‌زمینه (Auto Audio Ducking):', 'Audio Mixer & Background Music (Auto Ducking):')}
            </span>
            {bgMusicFile && <strong style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{bgMusicFile.name}</strong>}
          </div>

          <label className="range-field" style={{ marginTop: 6 }}>
            <div>
              <span>{tr('میزان صدای اصلی ویدیو (۰٪ = بی‌صدا)', 'Original Video Audio Volume (0% = Mute)')}</span>
              <strong>{Math.round(voiceVolume * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={voiceVolume}
              disabled={burning}
              onChange={(e) => setVoiceVolume(Number(e.target.value))}
            />
          </label>

          <div className="btn-row wrap" style={{ marginTop: 6 }}>
            <button type="button" className="pill-btn" disabled={burning} onClick={() => bgMusicInputRef.current?.click()}>
              <Music size={13} />
              {bgMusicFile ? tr('تعویض موزیک', 'Change Music') : tr('انتخاب آهنگ (MP3 / WAV / M4A)', 'Pick Music (MP3 / WAV / M4A)')}
            </button>
            {bgMusicFile && (
              <button type="button" className="pill-btn warn-pill" disabled={burning} onClick={() => setBgMusicFile(null)}>
                <Trash2 size={12} />
                {tr('حذف موزیک', 'Remove')}
              </button>
            )}
          </div>
          {bgMusicFile && (
            <>
              <label className="range-field" style={{ marginTop: 8 }}>
                <div>
                  <span>{tr('صدای موزیک پس‌زمینه', 'Background Music Volume')}</span>
                  <strong>{Math.round(bgMusicVolume * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.65}
                  step={0.02}
                  value={bgMusicVolume}
                  onChange={(e) => setBgMusicVolume(Number(e.target.value))}
                />
              </label>
              <label className="switch-label" style={{ marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={bgMusicDucking}
                  onChange={(e) => setBgMusicDucking(e.target.checked)}
                />
                <span>{tr('کاهش هوشمند صدای موزیک هنگام صحبت گوینده (Auto Audio Ducking)', 'Auto Audio Ducking (soften music while speaking)')}</span>
              </label>
            </>
          )}
          <input
            ref={bgMusicInputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setBgMusicFile(f);
              e.target.value = '';
            }}
          />
        </div>

        {/* Offline Auto TTS Dubbing / Voiceover */}
        {project.cues.length > 0 && (
          <div className="trim-box">
            <div className="progress-meta">
              <span>
                <Volume2 size={13} style={{ verticalAlign: 'middle' }} />{' '}
                {tr('دوبله / گویندگی خودکار روی زیرنویس (Auto TTS Dubbing):', 'Auto TTS Voiceover / Dubbing:')}
              </span>
              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  const sample = project.cues.find((c) => !c.hidden && c.text.trim())?.text || '';
                  if (sample) speakCuePreviewWeb(sample, ttsDubLang);
                }}
              >
                {tr('تست صدا', 'Test Voice')}
              </button>
            </div>
            {hasNativeTts ? (
              <>
                <label className="switch-label" style={{ marginTop: 6 }}>
                  <input
                    type="checkbox"
                    checked={ttsDubEnabled}
                    disabled={burning}
                    onChange={(e) => setTtsDubEnabled(e.target.checked)}
                  />
                  <span>{tr('ترکیب صدای گوینده آفلاین اندروید روی MP4 (صدای اصلی ویدیو خودکار کم می‌شود)', 'Bake offline Android TTS voiceover into MP4 (auto-ducks original voice)')}</span>
                </label>
                {ttsDubEnabled && (
                  <div className="form-grid-2" style={{ marginTop: 8 }}>
                    <label className="field">
                      <span>{tr('زبان گوینده TTS', 'TTS Voice Language')}</span>
                      <select value={ttsDubLang} onChange={(e) => setTtsDubLang(e.target.value)} disabled={burning}>
                        <option value="fa">{tr('فارسی (fa-IR)', 'Persian (fa-IR)')}</option>
                        <option value="en">{tr('انگلیسی (en-US)', 'English (en-US)')}</option>
                        <option value="ar">{tr('عربی (ar)', 'Arabic (ar)')}</option>
                        <option value="tr">{tr('ترکی (tr-TR)', 'Turkish (tr-TR)')}</option>
                        <option value="de">{tr('آلمانی (de-DE)', 'German (de-DE)')}</option>
                      </select>
                    </label>
                    <label className="range-field">
                      <div>
                        <span>{tr('سرعت خوانش گوینده', 'Speech Rate')}</span>
                        <strong>{ttsDubRate.toFixed(2)}×</strong>
                      </div>
                      <input
                        type="range"
                        min={0.8}
                        max={1.35}
                        step={0.05}
                        value={ttsDubRate}
                        onChange={(e) => setTtsDubRate(Number(e.target.value))}
                      />
                    </label>
                  </div>
                )}
              </>
            ) : (
              <span className="muted-p" style={{ fontSize: 11.5 }}>
                {tr(
                  'دوبله آفلاین داخل MP4 با موتور Text-to-Speech بومی در نسخه اندروید فعال است؛ روی وب می‌توانید با دکمه «تست صدا» پیش‌نمایش بشنوید.',
                  'Offline MP4 TTS dubbing runs natively on the Android app; use Test Voice above to preview on Web.'
                )}
              </span>
            )}
          </div>
        )}

        {burning && (
          <div className="progress-box">
            <div className="progress-meta">
              <span>{burnStage}</span>
              <span>{Math.round(burnRatio * 100)}%</span>
            </div>
            <div className="progress-bar">
              <div style={{ width: `${Math.round(burnRatio * 100)}%` }} />
            </div>
          </div>
        )}

        {burnError && <div className="error-banner">{burnError}</div>}

        <div className="btn-row wrap">
          {!burning ? (
            <button
              type="button"
              className="btn btn-accent full"
              disabled={!mediaBlob || !project.cues.length}
              onClick={handleStartHardsub}
            >
              <Video size={16} />
              {!project.isVideo
                ? tr('ساخت ویدیوی پادکست با موج صدا و زیرنویس (Audiogram MP4)', 'Render Podcast Video with Waveform & Subtitles (Audiogram MP4)')
                : burnTranslateMode === 'none'
                  ? tr('ساخت و دانلود ویدیوی زیرنویس‌دار', 'Render & Download Hardsub Video')
                  : tr('ترجمه خودکار و ساخت ویدیوی زیرنویس‌دار', 'Auto-Translate & Render Hardsub Video')}
            </button>
          ) : (
            <button type="button" className="btn btn-danger full" onClick={() => abortRef.current?.abort()}>
              <StopCircle size={16} />
              {tr('لغو ساخت ویدیو', 'Cancel Render')}
            </button>
          )}

          {mediaBlob && !burning && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              style={{ flex: 1 }}
              onClick={async () => {
                const ext = project.fileName?.split('.').pop() || (project.isVideo ? 'mp4' : 'm4a');
                await downloadBlobSmart(mediaBlob, `${safeBaseName}-raw.${ext}`);
                flashSaved(tr('فایل خام اصلی در حافظه/گالری ذخیره شد!', 'Original raw media saved!'));
              }}
            >
              <Download size={14} />
              {tr('ذخیره ویدیوی/صدای خام بدون زیرنویس', 'Save Raw Original File')}
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ flex: 1 }}
            onClick={onOpenCoverMaker}
          >
            <ImageIcon size={14} />
            {tr('ساخت کاور ریلز / تامبنیل یوتیوب', 'Reels Cover / Thumbnail Maker')}
          </button>
        </div>

        {/* Fast Native FFmpeg Tools (MP3/WAV Audio Extraction + Fast Video Compressor) */}
        {mediaBlob && !burning && (
          <div className="trim-box" style={{ marginTop: 8 }}>
            <div className="progress-meta">
              <span>
                <Zap size={13} style={{ verticalAlign: 'middle' }} />{' '}
                {hasNativeFfmpeg
                  ? tr('ابزار سریع FFmpeg بومی اندروید (استخراج MP3 و فشرده‌ساز ویدیو):', 'Fast Native Android FFmpeg Tools (MP3 & Compressor):')
                  : tr('استخراج سریع صدای ویدیو (آفلاین):', 'Quick Offline Audio Extractor:')}
              </span>
              {ffBusy && <strong>{ffBusy}</strong>}
            </div>
            <div className="btn-row wrap" style={{ marginTop: 6 }}>
              {(
                [
                  {
                    mode: 'mp3' as NativeFfmpegToolMode,
                    label: hasNativeFfmpeg ? tr('استخراج MP3 (FFmpeg)', 'Extract MP3 (FFmpeg)') : tr('استخراج فایل صوتی (WAV)', 'Extract Audio (WAV)'),
                    show: true,
                  },
                  {
                    mode: 'compress-720p' as NativeFfmpegToolMode,
                    label: tr('فشرده‌سازی 720p (اینستاگرام)', 'Compress 720p (Instagram)'),
                    show: hasNativeFfmpeg && project.isVideo,
                  },
                  {
                    mode: 'compress-compact' as NativeFfmpegToolMode,
                    label: tr('فشرده‌سازی کم‌حجم (تلگرام)', 'Compact Compress (Telegram)'),
                    show: hasNativeFfmpeg && project.isVideo,
                  },
                ].filter((x) => x.show)
              ).map((tool) => (
                <button
                  key={tool.mode}
                  type="button"
                  className="pill-btn"
                  disabled={Boolean(ffBusy)}
                  onClick={async () => {
                    setFfBusy(tr('در حال پردازش...', 'Processing...'));
                    try {
                      const res = await runFastMediaTool(
                        mediaBlob,
                        project.fileName || `${safeBaseName}.mp4`,
                        tool.mode,
                        (pct) => setFfBusy(`${pct}%`)
                      );
                      flashSaved(
                        tr(
                          `فایل «${res.fileName}» (${(res.sizeBytes / 1048576).toFixed(1)} MB) آماده و ذخیره شد!`,
                          `Saved "${res.fileName}" (${(res.sizeBytes / 1048576).toFixed(1)} MB)!`
                        )
                      );
                    } catch (err) {
                      setBurnError(err instanceof Error ? err.message : 'FFmpeg error');
                    } finally {
                      setFfBusy('');
                    }
                  }}
                >
                  <Zap size={12} />
                  {tool.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {/* Subtitle File Exports */}
      {exportSub === 'files' && (
      <div className="section-card">
        <div className="section-head compact">
          <Download size={16} />
          <h3>{tr('خروجی فایل زیرنویس (VLC، تلویزیون، پریمیر، یوتیوب)', 'Export Subtitle Files (VLC, TV, Premiere, YouTube)')}</h3>
        </div>

        <label className="switch-label">
          <input type="checkbox" checked={bidiFix} onChange={(e) => setBidiFix(e.target.checked)} />
          <span>{tr('اصلاح خودکار راست‌به‌چپ (BiDi / RLM) برای ترکیب فارسی و انگلیسی در VLC و تلویزیون', 'Auto BiDi / RLM fix for mixed RTL+LTR subtitles in VLC & TVs')}</span>
        </label>

        <div className="export-grid">
          <button type="button" className="export-tile" onClick={() => handleExportText('srt')}>
            <FileText size={18} />
            <strong>{tr('فایل SRT', 'SRT File')}</strong>
            <span>{tr('استاندارد جهانی (UTF-8 BOM فارسی)', 'Universal standard (UTF-8 BOM)')}</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('ass')}>
            <FileCode2 size={18} />
            <strong>{tr('فایل ASS استایل‌دار', 'Styled ASS File')}</strong>
            <span>{tr('حفظ فونت، رنگ، کادر و گوینده‌ها', 'Preserves font, colors, box & speakers')}</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('vtt')}>
            <FileText size={18} />
            <strong>{tr('فایل WebVTT', 'WebVTT File')}</strong>
            <span>{tr('مناسب وب، یوتیوب و پلیرهای مدرن', 'Best for Web, YouTube & HTML5')}</span>
          </button>

          <button type="button" className="export-tile" onClick={() => handleExportText('txt-ts')}>
            <FileText size={18} />
            <strong>{tr('متن زمان‌دار TXT', 'Timed Transcript TXT')}</strong>
            <span>{tr('متن کامل با برچسب ثانیه', 'Full transcript with timestamps')}</span>
          </button>

          <button
            type="button"
            className="export-tile"
            onClick={async () => {
              const cue =
                project.cues.find((c) => c.id === selectedCueId) ||
                project.cues.find((c) => currentTime >= c.start - 0.05 && currentTime <= c.end + 0.06) ||
                project.cues[0];
              if (!cue) return;
              const blob = await renderCueToTransparentPng(cue, style);
              await downloadBlobSmart(blob, `${safeBaseName}-sticker-${cue.id}.png`);
              flashSaved(tr('استیکر PNG شفاف آماده شد! مستقیم روی استوری یا Canva قرار دهید.', 'Transparent PNG sticker saved!'));
            }}
          >
            <ImageDown size={18} />
            <strong>{tr('استیکر PNG شفاف', 'Transparent PNG Sticker')}</strong>
            <span>{tr('برای استوری اینستاگرام، Canva و اینشات', 'Ready for IG Stories, Canva & InShot')}</span>
          </button>
        </div>

        <div className="btn-row wrap" style={{ marginTop: 8 }}>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleExportText('txt')}>
            {tr('دانلود متن ساده (.txt)', 'Download Plain Text (.txt)')}
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleCopySrt}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? tr('کپی شد!', 'Copied!') : tr('کپی متن SRT', 'Copy SRT')}
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleSendToAvanegar}>
            <ExternalLink size={14} />
            {tr('ارسال متن به آوانگار', 'Send Text to Avanegar')}
          </button>
          {(project.bilingualMode || project.cues.some((c) => c.secondaryText)) && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={async () => {
                await downloadTextSmart(
                  cuesToSingleTrackSrt(project.cues, 'primary', bidiFix),
                  `${safeBaseName}-${project.translatedLang || 'primary'}.srt`,
                  'application/x-subrip;charset=utf-8'
                );
                await downloadTextSmart(
                  cuesToSingleTrackSrt(project.cues, 'secondary', bidiFix),
                  `${safeBaseName}-${project.language || 'original'}.srt`,
                  'application/x-subrip;charset=utf-8'
                );
                flashSaved(tr('هر دو فایل SRT جداگانه (اصلی + ترجمه) برای آپلود در یوتیوب دانلود شدند!', 'Both separate SRT tracks downloaded for YouTube CC!'));
              }}
            >
              <Languages size={14} />
              {tr('خروجی ۲ فایل SRT مجزا (CC یوتیوب)', 'Export 2 Separate SRTs (YouTube CC)')}
            </button>
          )}
        </div>
      </div>
      )}

      {/* Offline OpusClip-style Viral Clips Finder & YouTube Chapters */}
      {exportSub === 'viral' && (viralClips.length > 0 || ytChapters.length > 0) && (
        <div className="section-card">
          <div className="section-head compact">
            <Scissors size={16} />
            <h3>{tr('کلیپ‌های وایرال پیشنهادی (سبک OpusClip) + چپترهای یوتیوب', 'Auto Viral Reels Clips & YouTube Chapters (Offline)')}</h3>
          </div>

          {viralClips.length > 0 && (
            <div className="viral-clips-list">
              {viralClips.map((clip, ci) => (
                <div key={clip.id} className="viral-clip-card">
                  <div className="viral-clip-top">
                    <span className="viral-score-badge">🔥 {clip.score}/100</span>
                    <span dir="ltr" className="muted-p" style={{ fontSize: 11.5 }}>
                      {formatShortTime(clip.startSec)} → {formatShortTime(clip.endSec)} ({clip.durationSec}s)
                    </span>
                  </div>
                  <strong className="viral-clip-title" dir="auto">
                    {ci + 1}. {clip.hookTitle}
                  </strong>
                  <span className="muted-p" style={{ fontSize: 11.5 }}>
                    {isEn ? clip.reasonEn : clip.reasonFa}
                  </span>
                  <div className="btn-row wrap" style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        onTrimChange(clip.startSec, clip.endSec);
                        onAspectRatioChange('9:16');
                        onUpdateStyle({ topLabelText: clip.hookTitle });
                        flashSaved(tr('بازه کلیپ، قاب 9:16 و تیتر قلاب تنظیم شد! الان روی ساخت ویدیو بزنید.', 'Clip trim, 9:16 Reels frame & Hook title applied!'));
                      }}
                    >
                      <Zap size={12} />
                      {tr('انتخاب برای خروجی ریلز 9:16', 'Apply Clip + 9:16 Reels')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {ytChapters.length > 0 && (
            <div className="trim-box" style={{ marginTop: 6 }}>
              <div className="progress-meta">
                <strong>{tr('چپتربندی آماده توضیحات یوتیوب (Chapters):', 'YouTube Description Chapters:')}</strong>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={async () => {
                    await navigator.clipboard.writeText(formatYoutubeChaptersText(ytChapters));
                    flashSaved(tr('چپترهای یوتیوب کپی شد!', 'YouTube chapters copied!'));
                  }}
                >
                  <Copy size={12} />
                  {tr('کپی چپترها', 'Copy Chapters')}
                </button>
              </div>
              <pre className="chapters-pre" dir="auto">
                {formatYoutubeChaptersText(ytChapters)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Captiono-style Offline Prepare Post (Reels/YouTube Caption + Hooks + Hashtags) */}
      {exportSub === 'viral' && project.cues.length > 0 && (
        <div className="section-card prepare-post-box">
          <div className="section-head compact">
            <Hash size={16} />
            <h3>{tr('آماده‌ساز کپشن، تیتر قلاب و هشتگ پست (آفلاین)', 'Prepare Post — Hooks, Caption & Hashtags (Offline)')}</h3>
          </div>
          <p className="muted-hint" style={{ margin: '0 0 6px' }}>
            {tr(
              'روی هر تیتر پیشنهادی بزنید تا به‌عنوان برچسب ثابت بالای ویدیو (Top Hook) تنظیم شود:',
              'Tap any suggested hook title to pin it as your Top Header Label on the video:'
            )}
          </p>
          <div className="hook-list">
            {preparedPost.hooks.map((hk, i) => (
              <button
                key={i}
                type="button"
                className="hook-pill-btn"
                onClick={() => {
                  onUpdateStyle({ topLabelText: hk.replace(/^[🔥⚡✅]\s*/, '') });
                  flashSaved(tr('تیتر قلاب روی برچسب بالای ویدیو قرار گرفت!', 'Hook pinned as Top Header Label!'));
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
                flashSaved(tr('کپشن و هشتگ‌های پست کپی شد!', 'Caption & hashtags copied!'));
              }}
            >
              <Copy size={13} />
              {tr('کپی کامل کپشن و هشتگ‌ها', 'Copy Caption & Hashtags')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(preparedPost.hashtags.join(' '));
                flashSaved(tr('فقط هشتگ‌ها کپی شد!', 'Hashtags copied!'));
              }}
            >
              <Hash size={13} />
              {tr('کپی فقط هشتگ‌ها', 'Copy Hashtags Only')}
            </button>
          </div>
        </div>
      )}

      {savedMsg && <div className="inline-toast success">{savedMsg}</div>}
    </div>
  );
};
