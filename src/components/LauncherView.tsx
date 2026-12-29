import React, { useMemo, useRef, useState } from 'react';
import {
  Captions,
  Clock,
  FileText,
  Film,
  FolderOpen,
  Languages,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SubtitleProject } from '../types';
import { type CueSegmentPreset, formatShortTime } from '../subtitles/formats';
import { getLangLabel } from '../engine/models';
import { TRANSLATE_LANGS } from '../translate/languages';

export interface AutoSubtitleJobSpec {
  file: File;
  speechLang: string;
  segmentPreset: CueSegmentPreset;
  autoTranslate: boolean;
  translateTarget: string;
  bilingual: boolean;
}

interface LauncherViewProps {
  mode: 'auto' | 'import';
  onModeChange: (m: 'auto' | 'import') => void;
  projects: SubtitleProject[];
  busyStage: string;
  busyRatio: number;
  busyPartial: string;
  errorMsg: string;
  onStartAutoSubtitle: (spec: AutoSubtitleJobSpec) => void;
  onImportSubtitleFile: (subFile: File, optionalMediaFile?: File) => void;
  onCreateManualVideoProject: (mediaFile: File) => void;
  onOpenProject: (project: SubtitleProject) => void;
  onDeleteProject: (id: string) => void;
}

const QUICK_ASR_LANGS = [
  { code: 'auto', label: 'تشخیص خودکار زبان (پیشنهادی)' },
  { code: 'en', label: 'انگلیسی (مدل ۳۳.۴ MB)' },
  { code: 'fa', label: 'فارسی (مدل ۳۵.۸ MB)' },
  { code: 'ar', label: 'عربی (مدل ۳۱.۳ MB)' },
  { code: 'tr', label: 'ترکی استانبولی (مدل ۳۱.۳ MB)' },
  { code: 'de', label: 'آلمانی (مدل ۳۲.۳ MB)' },
  { code: 'fr', label: 'فرانسوی (مدل ۳۲.۳ MB)' },
  { code: 'es', label: 'اسپانیایی (مدل ۳۲.۲ MB)' },
  { code: 'ru', label: 'روسی (مدل ۳۳.۴ MB)' },
  { code: 'it', label: 'ایتالیایی (مدل ۳۲.۲ MB)' },
  { code: 'ja', label: 'ژاپنی (مدل ۳۷ MB)' },
  { code: 'ko', label: 'کره‌ای (مدل ۳۶ MB)' },
  { code: 'zh-Hans', label: 'چینی (مدل ۳۷.۲ MB)' },
  { code: 'ku-Sorani', label: 'کردی سورانی (مدل ۳۵.۱ MB)' },
];

export const LauncherView: React.FC<LauncherViewProps> = ({
  mode,
  onModeChange,
  projects,
  busyStage,
  busyRatio,
  busyPartial,
  errorMsg,
  onStartAutoSubtitle,
  onImportSubtitleFile,
  onCreateManualVideoProject,
  onOpenProject,
  onDeleteProject,
}) => {
  const [speechLang, setSpeechLang] = useState('auto');
  const [segmentPreset, setSegmentPreset] = useState<CueSegmentPreset>('standard');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [translateTarget, setTranslateTarget] = useState('fa');
  const [bilingual, setBilingual] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'cues'>('newest');

  const [pendingSubFile, setPendingSubFile] = useState<File | null>(null);
  const [pendingPairVideo, setPendingPairVideo] = useState<File | null>(null);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const manualVideoRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const pairVideoRef = useRef<HTMLInputElement | null>(null);

  const isBusy = Boolean(busyStage);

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
            ساخت خودکار زیرنویس از ویدیو
          </button>
          <button
            type="button"
            className={`mode-btn ${mode === 'import' ? 'active' : ''}`}
            onClick={() => onModeChange('import')}
            disabled={isBusy}
          >
            <FileText size={16} />
            ورود فایل SRT / VTT / ASS
          </button>
        </div>

        <div className="studio-top">
          <div className="studio-heading">
            <h2>
              {mode === 'auto'
                ? 'استودیوی ساخت و چسباندن زیرنویس (۱۰۰٪ روی دستگاه)'
                : 'ویرایش، ترجمه و هاردساب فایل زیرنویس آماده'}
            </h2>
            <p>
              {mode === 'auto'
                ? 'ویدیو یا فایل صوتی را انتخاب کنید؛ با TinyASR زمان‌بندی می‌شود، با TinyTranslate ترجمه می‌شود و مستقیم روی ویدیو می‌چسبد.'
                : 'فایل زیرنویس SRT، VTT یا ASS را وارد کنید و در صورت نیاز همراه ویدیو روی آن استایل بدهید و بچسبانید.'}
            </p>
          </div>

          {mode === 'auto' && (
            <div className="studio-controls-row">
              <select
                className="select-box"
                value={speechLang}
                onChange={(e) => setSpeechLang(e.target.value)}
                disabled={isBusy}
                aria-label="زبان گفتار"
              >
                {QUICK_ASR_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>

              <select
                className="select-box"
                value={segmentPreset}
                onChange={(e) => setSegmentPreset(e.target.value as CueSegmentPreset)}
                disabled={isBusy}
                aria-label="الگوی خطوط"
              >
                <option value="standard">استاندارد (فیلم / یوتیوب)</option>
                <option value="short">کوتاه و تمیز</option>
                <option value="reels">ریلز / شورتس (سریع)</option>
              </select>
            </div>
          )}
        </div>

        {mode === 'auto' ? (
          <>
            <div className="studio-grid">
              {/* Left/Top Action Panel — mirrors Avanegar record-panel */}
              <div className="record-panel">
                <div className="record-actions">
                  <button
                    type="button"
                    className="btn btn-record"
                    disabled={isBusy}
                    onClick={() => mediaInputRef.current?.click()}
                  >
                    <Captions size={18} />
                    انتخاب ویدیو و ساخت زیرنویس
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isBusy}
                    onClick={() => manualVideoRef.current?.click()}
                  >
                    <Film size={15} />
                    زیرنویس دستی
                  </button>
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
                      <Languages size={14} style={{ verticalAlign: 'middle', marginLeft: 5 }} />
                      ترجمه خودکار بلافاصله پس از استخراج (TinyTranslate)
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
                            به {l.nameFa} ({l.nativeName})
                          </option>
                        ))}
                      </select>
                      <select
                        className="select-box"
                        value={bilingual ? 'bi' : 'mono'}
                        onChange={(e) => setBilingual(e.target.value === 'bi')}
                        disabled={isBusy}
                      >
                        <option value="mono">تک‌زبانه (فقط ترجمه)</option>
                        <option value="bi">دوزبانه (ترجمه + اصلی)</option>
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
                <div className="dropzone-title">آپلود یا کشیدن فایل ویدیو و صدا</div>
                <div className="dropzone-sub">
                  پشتیبانی از MP4، MOV، WebM، MKV، MP3، WAV و M4A — پردازش ۱۰۰٪ آفلاین روی دستگاه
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
                {pendingSubFile ? pendingSubFile.name : '۱. انتخاب فایل زیرنویس (.srt / .vtt / .ass)'}
              </div>
              <div className="dropzone-sub">اجباری — پشتیبانی کامل از فارسی و یونیکد</div>
            </div>

            <div
              className="dropzone"
              onClick={() => pairVideoRef.current?.click()}
            >
              <div className="dropzone-icon">
                <Film size={20} />
              </div>
              <div className="dropzone-title">
                {pendingPairVideo ? pendingPairVideo.name : '۲. انتخاب ویدیوی همراه (اختیاری)'}
              </div>
              <div className="dropzone-sub">برای پیش‌نمایش زنده و چسباندن (Hardsub) روی ویدیو</div>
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
                باز کردن در استودیوی زیرنویس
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
            placeholder="جستجو در نام پروژه و متن زیرنویس‌ها..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <select
          className="select-box"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'cues')}
          aria-label="مرتب‌سازی"
        >
          <option value="newest">جدیدترین</option>
          <option value="oldest">قدیمی‌ترین</option>
          <option value="cues">بیشترین خط زیرنویس</option>
        </select>
      </div>

      {visibleProjects.length === 0 ? (
        <div className="empty-archive-card">
          <Captions size={34} />
          <h3>هنوز پروژه زیرنویسی ذخیره نشده است</h3>
          <p>
            یک ویدیو یا فایل SRT انتخاب کنید تا پروژه به‌صورت آفلاین در دستگاه ذخیره شود و هر زمان بتوانید ویرایش، ترجمه یا هاردساب کنید.
          </p>
        </div>
      ) : (
        <section className="notes-grid">
          {visibleProjects.map((p) => (
            <article key={p.id} className="note-card" onClick={() => onOpenProject(p)}>
              <div className="note-card-top">
                <span className="cat-pill">
                  {p.bilingualMode ? '🌐 دوزبانه' : p.translatedLang ? '🌍 ترجمه‌شده' : p.isVideo ? '🎬 ویدیو' : '📝 زیرنویس'}
                </span>
                <button
                  type="button"
                  className="icon-btn-xs"
                  title="حذف پروژه"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm(`پروژه «${p.title}» حذف شود؟`)) {
                      onDeleteProject(p.id);
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <h3 className="note-card-title">{p.title}</h3>

              {p.cues[0] && (
                <p className="note-card-snippet" dir="auto">
                  {p.cues.slice(0, 2).map((c) => c.text).join(' — ')}
                </p>
              )}

              <div className="note-card-meta">
                <span>{p.cues.length} خط</span>
                <span>
                  <Clock size={12} /> {formatShortTime(p.durationSec)}
                </span>
                <span>{getLangLabel(p.language)}</span>
                {p.translatedLang && <span className="lang-arrow">→ {p.translatedLang.toUpperCase()}</span>}
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
};
