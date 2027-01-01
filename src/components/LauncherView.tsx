import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Captions,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  FolderOpen,
  Languages,
  Link2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SubtitleProject } from '../types';
import { type CueSegmentPreset, formatShortTime } from '../subtitles/formats';
import { getLangLabel } from '../engine/models';
import { TRANSLATE_LANGS } from '../translate/languages';
import {
  detectLinkPlatform,
  extractUrlFromText,
  isAndroidDownloaderAvailable,
  type VideoDownloadQuality,
} from '../utils/nativeDownloader';
import { useI18n } from '../i18n';

export type LauncherMode = 'auto' | 'link' | 'import';

export interface AutoSubtitleJobSpec {
  file: File;
  speechLang: string;
  segmentPreset: CueSegmentPreset;
  autoTranslate: boolean;
  translateTarget: string;
  bilingual: boolean;
}

export interface LinkSubtitleJobSpec {
  url: string;
  quality: VideoDownloadQuality;
  speechLang: string;
  segmentPreset: CueSegmentPreset;
  autoTranslate: boolean;
  translateTarget: string;
  bilingual: boolean;
  saveRawToGallery?: boolean;
}

interface LauncherViewProps {
  mode: LauncherMode;
  onModeChange: (m: LauncherMode) => void;
  projects: SubtitleProject[];
  busyStage: string;
  busyRatio: number;
  busyPartial: string;
  errorMsg: string;
  canCancelBusy?: boolean;
  onCancelBusy?: () => void;
  sharedLinkUrl?: string;
  onStartAutoSubtitle: (spec: AutoSubtitleJobSpec) => void;
  onStartLinkDownload: (spec: LinkSubtitleJobSpec) => void;
  onImportSubtitleFile: (subFile: File, optionalMediaFile?: File) => void;
  onCreateManualVideoProject: (mediaFile: File) => void;
  onOpenProject: (project: SubtitleProject) => void;
  onDuplicateProject: (project: SubtitleProject) => void;
  onDeleteProject: (id: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onOpenModels: () => void;
  onOpenTeleprompter: () => void;
}

const QUICK_ASR_LANGS = [
  { code: 'auto', labelFa: 'تشخیص خودکار زبان (پیشنهادی)', labelEn: 'Auto-Detect Language (Recommended)' },
  { code: 'fa', labelFa: 'فارسی (آفلاین آماده — ۳۵.۸ MB)', labelEn: 'Persian / Farsi (Offline Ready — 35.8 MB)' },
  { code: 'en', labelFa: 'انگلیسی (مدل ۳۳.۴ MB)', labelEn: 'English (33.4 MB)' },
  { code: 'ar', labelFa: 'عربی (مدل ۳۱.۳ MB)', labelEn: 'Arabic (31.3 MB)' },
  { code: 'tr', labelFa: 'ترکی استانبولی (مدل ۳۱.۳ MB)', labelEn: 'Turkish (31.3 MB)' },
  { code: 'de', labelFa: 'آلمانی (مدل ۳۲.۳ MB)', labelEn: 'German (32.3 MB)' },
  { code: 'fr', labelFa: 'فرانسوی (مدل ۳۲.۳ MB)', labelEn: 'French (32.3 MB)' },
  { code: 'es', labelFa: 'اسپانیایی (مدل ۳۲.۲ MB)', labelEn: 'Spanish (32.2 MB)' },
  { code: 'ru', labelFa: 'روسی (مدل ۳۳.۴ MB)', labelEn: 'Russian (33.4 MB)' },
  { code: 'it', labelFa: 'ایتالیایی (مدل ۳۲.۲ MB)', labelEn: 'Italian (32.2 MB)' },
  { code: 'ja', labelFa: 'ژاپنی (مدل ۳۷ MB)', labelEn: 'Japanese (37 MB)' },
  { code: 'ko', labelFa: 'کره‌ای (مدل ۳۶ MB)', labelEn: 'Korean (36 MB)' },
  { code: 'zh-Hans', labelFa: 'چینی (مدل ۳۷.۲ MB)', labelEn: 'Chinese (37.2 MB)' },
  { code: 'ku-Sorani', labelFa: 'کردی سورانی (مدل ۳۵.۱ MB)', labelEn: 'Kurdish Sorani (35.1 MB)' },
];

export const LauncherView: React.FC<LauncherViewProps> = ({
  mode,
  onModeChange,
  projects,
  busyStage,
  busyRatio,
  busyPartial,
  errorMsg,
  canCancelBusy,
  onCancelBusy,
  sharedLinkUrl,
  onStartAutoSubtitle,
  onStartLinkDownload,
  onImportSubtitleFile,
  onCreateManualVideoProject,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onExportBackup,
  onImportBackup,
  onOpenModels,
  onOpenTeleprompter,
}) => {
  const { isEn, tr } = useI18n();
  const hasNativeDownloader = isAndroidDownloaderAvailable();
  const [speechLang, setSpeechLang] = useState('auto');
  const [segmentPreset, setSegmentPreset] = useState<CueSegmentPreset>('standard');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [translateTarget, setTranslateTarget] = useState('fa');
  const [bilingual, setBilingual] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'cues'>('newest');

  const [linkUrl, setLinkUrl] = useState('');
  const [linkQuality, setLinkQuality] = useState<VideoDownloadQuality>('720p');
  const [saveRawToGallery, setSaveRawToGallery] = useState(false);

  const [pendingSubFile, setPendingSubFile] = useState<File | null>(null);
  const [pendingPairVideo, setPendingPairVideo] = useState<File | null>(null);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const manualVideoRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const pairVideoRef = useRef<HTMLInputElement | null>(null);
  const backupImportRef = useRef<HTMLInputElement | null>(null);

  const isBusy = Boolean(busyStage);
  const extractedLink = useMemo(() => extractUrlFromText(linkUrl), [linkUrl]);
  const detectedPlatform = useMemo(
    () => (extractedLink ? detectLinkPlatform(extractedLink) : null),
    [extractedLink]
  );

  useEffect(() => {
    if (sharedLinkUrl) {
      setLinkUrl(sharedLinkUrl);
    }
  }, [sharedLinkUrl]);

  const handleLinkInputChange = (val: string) => {
    setLinkUrl(val);
    const low = val.toLowerCase();
    if (low.includes('instagram.com/reel') || low.includes('youtube.com/shorts') || low.includes('tiktok.com')) {
      setSegmentPreset('reels');
    }
  };

  const handlePasteLink = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        const clean = extractUrlFromText(txt) || txt.trim();
        handleLinkInputChange(clean);
      }
    } catch {
      // Clipboard API may require focus/permission in WebView; user can long-press input to paste
    }
  };

  const handleTriggerLinkDownload = () => {
    if (!extractedLink || isBusy) return;
    onStartLinkDownload({
      url: extractedLink,
      quality: linkQuality,
      speechLang,
      segmentPreset,
      autoTranslate,
      translateTarget,
      bilingual,
      saveRawToGallery,
    });
  };

  const handlePickedMedia = (file: File) => {
    onStartAutoSubtitle({
      file,
      speechLang,
      segmentPreset,
      autoTranslate,
      translateTarget,
      bilingual,
    });
  };

  const visibleProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.cues.some((c) => c.text.toLowerCase().includes(q))
      );
    });
    if (sortBy === 'oldest') return [...list].sort((a, b) => a.updatedAt - b.updatedAt);
    if (sortBy === 'cues') return [...list].sort((a, b) => b.cues.length - a.cues.length);
    return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [projects, searchQuery, sortBy]);

  return (
    <>
      {/* Main Studio Card — exact Avanegar studio-card style */}
      <section className="studio-card">
        <div className="mode-switch">
          <button
            type="button"
            className={`mode-btn ${mode === 'auto' ? 'active' : ''}`}
            onClick={() => onModeChange('auto')}
            disabled={isBusy}
          >
            <Captions size={16} />
            {tr('ساخت خودکار زیرنویس از ویدیو', 'Auto-Generate Subtitles from Video')}
          </button>
          {hasNativeDownloader && (
            <button
              type="button"
              className={`mode-btn ${mode === 'link' ? 'active' : ''}`}
              onClick={() => onModeChange('link')}
              disabled={isBusy}
            >
              <Link2 size={16} />
              {tr('دانلود از لینک (اینستاگرام / یوتیوب)', 'Download Link (Instagram / YouTube)')}
            </button>
          )}
          <button
            type="button"
            className={`mode-btn ${mode === 'import' ? 'active' : ''}`}
            onClick={() => onModeChange('import')}
            disabled={isBusy}
          >
            <FileText size={16} />
            {tr('ورود فایل SRT / VTT / ASS', 'Import SRT / VTT / ASS File')}
          </button>
        </div>

        <div className="studio-top">
          <div className="studio-heading">
            <h2>
              {mode === 'auto'
                ? tr('استودیوی ساخت و چسباندن زیرنویس (۱۰۰٪ روی دستگاه)', 'Offline AI Subtitle & Hardsub Studio (100% On-Device)')
                : mode === 'link'
                  ? tr('دانلود مستقیم از اینستاگرام و یوتیوب + زیرنویس خودکار', 'Download Instagram & YouTube Links + Auto-Subtitle')
                  : tr('ویرایش، ترجمه و هاردساب فایل زیرنویس آماده', 'Edit, Translate & Burn Existing Subtitles')}
            </h2>
            <p>
              {mode === 'auto'
                ? tr(
                    'ویدیو یا فایل صوتی را انتخاب کنید؛ با TinyASR زمان‌بندی می‌شود، با TinyTranslate ترجمه می‌شود و مستقیم روی ویدیو می‌چسبد.',
                    'Pick a video or audio file — transcribe with TinyASR, translate offline with TinyTranslate, style & burn directly into MP4.'
                  )
                : mode === 'link'
                  ? tr(
                      'لینک ریلز/پست اینستاگرام، یوتیوب، شورتس، تیک‌تاک یا X را وارد کنید تا مستقیم روی گوشی دانلود و بلافاصله آفلاین زیرنویس شود.',
                      'Paste an Instagram Reel/Post, YouTube, Shorts, TikTok, or X link to download natively on your phone and auto-subtitle offline.'
                    )
                  : tr(
                      'فایل زیرنویس SRT، VTT یا ASS را وارد کنید و در صورت نیاز همراه ویدیو روی آن استایل بدهید و بچسبانید.',
                      'Import any SRT, VTT, or ASS subtitle file and optionally attach a video to preview, style & burn hardsubs.'
                    )}
            </p>
          </div>

          {(mode === 'auto' || mode === 'link') && (
            <div className="studio-controls-row">
              <select
                className="select-box"
                value={speechLang}
                onChange={(e) => setSpeechLang(e.target.value)}
                disabled={isBusy}
                aria-label={tr('زبان گفتار', 'Speech Language')}
              >
                {QUICK_ASR_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {isEn ? l.labelEn : l.labelFa}
                  </option>
                ))}
              </select>

              <select
                className="select-box"
                value={segmentPreset}
                onChange={(e) => setSegmentPreset(e.target.value as CueSegmentPreset)}
                disabled={isBusy}
                aria-label={tr('الگوی خطوط', 'Line Pattern')}
              >
                <option value="standard">{tr('استاندارد (فیلم / یوتیوب)', 'Standard (Movie / YouTube)')}</option>
                <option value="short">{tr('کوتاه و تمیز', 'Short & Clean')}</option>
                <option value="reels">{tr('ریلز / شورتس (سریع)', 'Reels / Shorts (Fast)')}</option>
              </select>
            </div>
          )}
        </div>

        {mode === 'auto' ? (
          <>
            <div className="home-quick-grid">
              <button
                type="button"
                className="home-quick-tile hero-primary"
                disabled={isBusy}
                onClick={() => mediaInputRef.current?.click()}
              >
                <span className="home-quick-icon">
                  <Captions size={18} />
                </span>
                <strong>{tr('انتخاب ویدیو / صدا', 'Pick Video / Audio')}</strong>
                <span>{tr('تولید خودکار و آفلاین زیرنویس', 'Offline AI auto-subtitles')}</span>
              </button>

              {hasNativeDownloader && (
                <button
                  type="button"
                  className="home-quick-tile"
                  disabled={isBusy}
                  onClick={() => onModeChange('link')}
                >
                  <span className="home-quick-icon">
                    <Link2 size={18} />
                  </span>
                  <strong>{tr('لینک اینستاگرام / یوتیوب', 'Instagram / YouTube')}</strong>
                  <span>{tr('دانلود مستقیم + زیرنویس خودکار', 'Direct download + auto-sub')}</span>
                </button>
              )}

              <button
                type="button"
                className="home-quick-tile"
                disabled={isBusy}
                onClick={onOpenTeleprompter}
              >
                <span className="home-quick-icon">
                  <Camera size={18} />
                </span>
                <strong>{tr('ضبط با تله‌پرامپتر', 'Teleprompter Cam')}</strong>
                <span>{tr('متن روی دوربین + زیرنویس فوری', 'Script near lens + instant sub')}</span>
              </button>

              <button
                type="button"
                className="home-quick-tile"
                disabled={isBusy}
                onClick={() => manualVideoRef.current?.click()}
              >
                <span className="home-quick-icon">
                  <Film size={18} />
                </span>
                <strong>{tr('زیرنویس دستی', 'Manual Subtitles')}</strong>
                <span>{tr('شروع سریع روی ویدیوی دلخواه', 'Write custom cues on video')}</span>
              </button>
            </div>

            <div className="studio-grid">
              {/* Auto-Translate & Settings Panel */}
              <div className="record-panel">
                <div className="auto-translate-box" style={{ borderStyle: 'solid' }}>
                  <label className="switch-label">
                    <input
                      type="checkbox"
                      checked={autoTranslate}
                      onChange={(e) => setAutoTranslate(e.target.checked)}
                      disabled={isBusy}
                    />
                    <span>
                      <Languages size={14} style={{ verticalAlign: 'middle', marginInlineEnd: 5 }} />
                      {tr('ترجمه خودکار بلافاصله پس از استخراج (TinyTranslate)', 'Auto-translate right after transcription (TinyTranslate)')}
                    </span>
                  </label>

                  {autoTranslate && (
                    <div className="form-grid-2" style={{ marginTop: 10 }}>
                      <select
                        className="select-box"
                        value={translateTarget}
                        onChange={(e) => setTranslateTarget(e.target.value)}
                        disabled={isBusy}
                      >
                        {TRANSLATE_LANGS.map((l) => (
                          <option key={l.code} value={l.code}>
                            {isEn ? `To ${l.nameEn} (${l.nativeName})` : `به ${l.nameFa} (${l.nativeName})`}
                          </option>
                        ))}
                      </select>
                      <select
                        className="select-box"
                        value={bilingual ? 'bi' : 'mono'}
                        onChange={(e) => setBilingual(e.target.value === 'bi')}
                        disabled={isBusy}
                      >
                        <option value="mono">{tr('تک‌زبانه (فقط ترجمه)', 'Single language (Translation only)')}</option>
                        <option value="bi">{tr('دوزبانه (ترجمه + اصلی)', 'Bilingual (Translated + Original)')}</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Right/Bottom Dropzone — exact Avanegar dropzone */}
              <div
                className={`dropzone ${dragOver ? 'dragging' : ''}`}
                onClick={() => !isBusy && mediaInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !isBusy) handlePickedMedia(f);
                }}
              >
                <div className="dropzone-icon">
                  <Upload size={20} />
                </div>
                <div className="dropzone-title">{tr('آپلود یا کشیدن فایل ویدیو و صدا', 'Upload or Drop Video / Audio File')}</div>
                <div className="dropzone-sub">
                  {tr(
                    'پشتیبانی از MP4، MOV، WebM، MKV، MP3، WAV و M4A — پردازش ۱۰۰٪ آفلاین روی دستگاه',
                    'Supports MP4, MOV, WebM, MKV, MP3, WAV & M4A — 100% offline on-device processing'
                  )}
                </div>
              </div>
            </div>

            {isBusy && (
              <div className="progress-banner">
                <div className="progress-row">
                  <strong>{busyStage}</strong>
                  <span>{Math.round(busyRatio * 100)}٪</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.max(5, Math.round(busyRatio * 100))}%` }} />
                </div>
                {busyPartial && (
                  <div className="live-preview" dir="auto" style={{ minHeight: 42, marginTop: 4 }}>
                    {busyPartial.slice(-200)}
                  </div>
                )}
              </div>
            )}

            <input
              ref={mediaInputRef}
              type="file"
              accept="video/*,audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePickedMedia(f);
                e.target.value = '';
              }}
            />
            <input
              ref={manualVideoRef}
              type="file"
              accept="video/*,audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onCreateManualVideoProject(f);
                e.target.value = '';
              }}
            />
          </>
        ) : mode === 'link' && hasNativeDownloader ? (
          <div className="link-downloader-panel">
            <div className="link-input-row">
              <div className="link-input-wrap">
                <Link2 size={16} className="link-input-icon" />
                <input
                  type="url"
                  dir="ltr"
                  className="link-url-input"
                  placeholder="https://www.instagram.com/reel/... or https://youtube.com/watch?v=..."
                  value={linkUrl}
                  onChange={(e) => handleLinkInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && extractedLink && !isBusy) {
                      handleTriggerLinkDownload();
                    }
                  }}
                  disabled={isBusy}
                />
                {linkUrl && !isBusy && (
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={() => setLinkUrl('')}
                    aria-label={tr('پاک کردن لینک', 'Clear link')}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handlePasteLink}
                disabled={isBusy}
              >
                <ClipboardPaste size={15} />
                {tr('چسباندن', 'Paste')}
              </button>
            </div>

            {detectedPlatform && (
              <div className="platform-detect-row">
                <span className={`platform-pill platform-${detectedPlatform}`}>
                  {detectedPlatform === 'youtube'
                    ? 'YouTube'
                    : detectedPlatform === 'instagram'
                      ? 'Instagram'
                      : detectedPlatform === 'tiktok'
                        ? 'TikTok'
                        : detectedPlatform === 'x'
                          ? 'X / Twitter'
                          : tr('لینک ویدیو', 'Video Link')}
                </span>
                <span className="muted-p" style={{ fontSize: 11.5 }}>
                  {tr('لینک معتبر شناسایی شد', 'Valid link detected')}
                </span>
              </div>
            )}

            <div className="quality-row">
              <span className="mini-label">{tr('کیفیت دانلود:', 'Download Quality:')}</span>
              <div className="quality-pills">
                {(
                  [
                    { id: '720p', fa: '720p سریع (پیشنهادی)', en: '720p Fast (Recommended)' },
                    { id: '1080p', fa: '1080p HD (با FFmpeg)', en: '1080p HD (FFmpeg)' },
                    { id: 'best', fa: 'بالاترین کیفیت', en: 'Best Quality' },
                    { id: 'audio', fa: 'فقط صدا (پادکست)', en: 'Audio Only (Podcast)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`quality-chip ${linkQuality === opt.id ? 'active' : ''}`}
                    onClick={() => setLinkQuality(opt.id)}
                    disabled={isBusy}
                  >
                    {isEn ? opt.en : opt.fa}
                  </button>
                ))}
              </div>
            </div>

            <div className="auto-translate-box">
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={autoTranslate}
                  onChange={(e) => setAutoTranslate(e.target.checked)}
                  disabled={isBusy}
                />
                <span>
                  <Languages size={14} style={{ verticalAlign: 'middle', marginInlineEnd: 5 }} />
                  {tr('ترجمه خودکار بلافاصله پس از دانلود و استخراج (TinyTranslate)', 'Auto-translate right after download & transcription (TinyTranslate)')}
                </span>
              </label>

              {autoTranslate && (
                <div className="form-grid-2" style={{ marginTop: 10 }}>
                  <select
                    className="select-box"
                    value={translateTarget}
                    onChange={(e) => setTranslateTarget(e.target.value)}
                    disabled={isBusy}
                  >
                    {TRANSLATE_LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {isEn ? `To ${l.nameEn} (${l.nativeName})` : `به ${l.nameFa} (${l.nativeName})`}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select-box"
                    value={bilingual ? 'bi' : 'mono'}
                    onChange={(e) => setBilingual(e.target.value === 'bi')}
                    disabled={isBusy}
                  >
                    <option value="mono">{tr('تک‌زبانه (فقط ترجمه)', 'Single language (Translation only)')}</option>
                    <option value="bi">{tr('دوزبانه (ترجمه + اصلی)', 'Bilingual (Translated + Original)')}</option>
                  </select>
                </div>
              )}
              <label className="switch-label" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={saveRawToGallery}
                  onChange={(e) => setSaveRawToGallery(e.target.checked)}
                  disabled={isBusy}
                />
                <span>
                  {tr('ذخیره نسخه خام ویدیوی دانلودشده در گالری (Downloads/Zirnegar)', 'Also save raw downloaded video to Gallery (Downloads/Zirnegar)')}
                </span>
              </label>
            </div>

            <div className="link-actions-bar">
              <button
                type="button"
                className="btn btn-record"
                style={{ flex: 1 }}
                disabled={!extractedLink || isBusy}
                onClick={handleTriggerLinkDownload}
              >
                <Download size={17} />
                {tr('دانلود ویدیو و ساخت زیرنویس خودکار', 'Download Video & Generate Subtitles')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy}
                onClick={onOpenModels}
                title={tr('به‌روزرسانی موتور دانلود yt-dlp', 'Update yt-dlp downloader engine')}
              >
                <RefreshCw size={14} />
                {tr('آپدیت موتور', 'Update Engine')}
              </button>
            </div>

            {isBusy && (
              <div className="progress-banner">
                <div className="progress-row">
                  <strong>{busyStage}</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span>{Math.round(busyRatio * 100)}٪</span>
                    {canCancelBusy && onCancelBusy && (
                      <button type="button" className="btn btn-sm btn-danger-soft" onClick={onCancelBusy}>
                        <X size={13} />
                        {tr('لغو', 'Cancel')}
                      </button>
                    )}
                  </div>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.max(5, Math.round(busyRatio * 100))}%` }} />
                </div>
                {busyPartial && (
                  <div className="live-preview" dir="auto" style={{ minHeight: 42, marginTop: 4 }}>
                    {busyPartial.slice(-200)}
                  </div>
                )}
              </div>
            )}

            <div className="link-hint-box">
              {tr(
                'نکته: برای دانلود از اینستاگرام و یوتیوب در ایران، فیلترشکن گوشی روشن باشد. همچنین می‌توانید مستقیم از داخل اپ اینستاگرام یا یوتیوب گزینه Share ← زیرنگار را بزنید تا دانلود و زیرنویس خودکار شروع شود.',
                'Tip: Public Instagram Reels/Posts, YouTube, Shorts, TikTok & X links work directly. You can also tap Share → Zirnegar inside Instagram or YouTube to download and subtitle in 1 tap!'
              )}
            </div>
          </div>
        ) : (
          <div className="studio-grid">
            <div
              className="dropzone"
              onClick={() => subInputRef.current?.click()}
            >
              <div className="dropzone-icon">
                <FileText size={20} />
              </div>
              <div className="dropzone-title">
                {pendingSubFile
                  ? pendingSubFile.name
                  : tr('۱. انتخاب فایل زیرنویس (.srt / .vtt / .ass)', '1. Pick Subtitle File (.srt / .vtt / .ass)')}
              </div>
              <div className="dropzone-sub">
                {tr('اجباری — پشتیبانی کامل از فارسی و یونیکد', 'Required — Full UTF-8 & Persian Windows-1256 support')}
              </div>
            </div>

            <div
              className="dropzone"
              onClick={() => pairVideoRef.current?.click()}
            >
              <div className="dropzone-icon">
                <Film size={20} />
              </div>
              <div className="dropzone-title">
                {pendingPairVideo
                  ? pendingPairVideo.name
                  : tr('۲. انتخاب ویدیوی همراه (اختیاری)', '2. Attach Matching Video (Optional)')}
              </div>
              <div className="dropzone-sub">
                {tr('برای پیش‌نمایش زنده و چسباندن (Hardsub) روی ویدیو', 'For live preview and burning hardsubs into MP4')}
              </div>
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <button
                type="button"
                className="btn btn-record"
                style={{ width: '100%' }}
                disabled={!pendingSubFile}
                onClick={() => {
                  if (pendingSubFile) {
                    onImportSubtitleFile(pendingSubFile, pendingPairVideo || undefined);
                    setPendingSubFile(null);
                    setPendingPairVideo(null);
                  }
                }}
              >
                <FolderOpen size={16} />
                {tr('باز کردن در استودیوی زیرنویس', 'Open in Subtitle Studio')}
              </button>
            </div>

            <input
              ref={subInputRef}
              type="file"
              accept=".srt,.vtt,.ass,.ssa,.txt"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setPendingSubFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={pairVideoRef}
              type="file"
              accept="video/*,audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setPendingPairVideo(f);
                e.target.value = '';
              }}
            />
          </div>
        )}

        {errorMsg && <div className="alert-banner">{errorMsg}</div>}
      </section>

      {/* Toolbar & Projects Archive — exact Avanegar toolbar + notes-grid */}
      <div id="projects-archive" className="toolbar">
        <div className="search-wrap">
          <Search size={16} />
          <input
            type="text"
            className="search-input"
            placeholder={tr('جستجو در نام پروژه و متن زیرنویس‌ها...', 'Search project titles and subtitle text...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <select
          className="select-box"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'cues')}
          aria-label={tr('مرتب‌سازی', 'Sort')}
        >
          <option value="newest">{tr('جدیدترین', 'Newest')}</option>
          <option value="oldest">{tr('قدیمی‌ترین', 'Oldest')}</option>
          <option value="cues">{tr('بیشترین خط زیرنویس', 'Most Cues')}</option>
        </select>

        <div className="btn-row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={projects.length === 0}
            onClick={onExportBackup}
            title={tr('پشتیبان‌گیری از تمام پروژه‌ها (JSON)', 'Backup all projects as JSON')}
          >
            <Download size={14} />
            {tr('بکاپ پروژه‌ها', 'Backup')}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => backupImportRef.current?.click()}
            title={tr('بازیابی پروژه‌ها از فایل بکاپ JSON', 'Restore projects from JSON backup')}
          >
            <Upload size={14} />
            {tr('بازیابی', 'Restore')}
          </button>
          <input
            ref={backupImportRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportBackup(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {visibleProjects.length === 0 ? (
        <div className="empty-archive-card">
          <Captions size={34} />
          <h3>{tr('هنوز پروژه زیرنویسی ذخیره نشده است', 'No Subtitle Projects Saved Yet')}</h3>
          <p>
            {tr(
              'یک ویدیو یا فایل SRT انتخاب کنید تا پروژه به‌صورت آفلاین در دستگاه ذخیره شود و هر زمان بتوانید ویرایش، ترجمه یا هاردساب کنید.',
              'Pick a video or SRT file to save your project offline on this device and edit, translate, style, or burn hardsubs anytime.'
            )}
          </p>
        </div>
      ) : (
        <section className="notes-grid">
          {visibleProjects.map((p) => (
            <article key={p.id} className="note-card" onClick={() => onOpenProject(p)}>
              <div className="note-card-top">
                <span className="cat-pill">
                  {p.bilingualMode
                    ? tr('🌐 دوزبانه', '🌐 Bilingual')
                    : p.translatedLang
                      ? tr('🌍 ترجمه‌شده', '🌍 Translated')
                      : p.isVideo
                        ? tr('🎬 ویدیو', '🎬 Video')
                        : tr('📝 زیرنویس', '📝 Subtitles')}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title={tr('کپی کردن پروژه (برای ساخت نسخه 9:16 و 16:9 جداگانه)', 'Duplicate project')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateProject(p);
                    }}
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title={tr('حذف پروژه', 'Delete Project')}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(tr(`پروژه «${p.title}» حذف شود؟`, `Delete project "${p.title}"?`))) {
                        onDeleteProject(p.id);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              <h3 className="note-card-title">{p.title}</h3>

              {p.cues[0] && (
                <p className="note-card-snippet" dir="auto">
                  {p.cues.slice(0, 2).map((c) => c.text).join(' — ')}
                </p>
              )}

              <div className="note-card-meta">
                <span>{p.cues.length} {tr('خط', 'cues')}</span>
                <span>
                  <Clock size={12} /> {formatShortTime(p.durationSec)}
                </span>
                <span>{isEn ? p.language.toUpperCase() : getLangLabel(p.language)}</span>
                {p.translatedLang && <span className="lang-arrow">→ {p.translatedLang.toUpperCase()}</span>}
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
};
