import React, { useRef, useState } from 'react';
import {
  Captions,
  Clock,
  FileText,
  Film,
  FolderOpen,
  Languages,
  Sparkles,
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
  { code: 'auto', label: 'تشخیص خودکار زبان ویدیو (پیشنهادی)' },
  { code: 'en', label: 'انگلیسی (English — ۳۳.۴ MB)' },
  { code: 'fa', label: 'فارسی (Persian — ۳۵.۸ MB)' },
  { code: 'ar', label: 'عربی (Arabic — ۳۱.۳ MB)' },
  { code: 'tr', label: 'ترکی استانبولی (Turkish — ۳۱.۳ MB)' },
  { code: 'de', label: 'آلمانی (German — ۳۲.۳ MB)' },
  { code: 'fr', label: 'فرانسوی (French — ۳۲.۳ MB)' },
  { code: 'es', label: 'اسپانیایی (Spanish — ۳۲.۲ MB)' },
  { code: 'ru', label: 'روسی (Russian — ۳۳.۴ MB)' },
  { code: 'it', label: 'ایتالیایی (Italian — ۳۲.۲ MB)' },
  { code: 'ja', label: 'ژاپنی (Japanese — ۳۷ MB)' },
  { code: 'ko', label: 'کره‌ای (Korean — ۳۶ MB)' },
  { code: 'zh-Hans', label: 'چینی (Chinese — ۳۷.۲ MB)' },
  { code: 'ku-Sorani', label: 'کردی سورانی (۳۵.۱ MB)' },
];

export const LauncherView: React.FC<LauncherViewProps> = ({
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
  const [tab, setTab] = useState<'auto' | 'import'>('auto');
  const [speechLang, setSpeechLang] = useState('auto');
  const [segmentPreset, setSegmentPreset] = useState<CueSegmentPreset>('standard');
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [translateTarget, setTranslateTarget] = useState('fa');
  const [bilingual, setBilingual] = useState(false);
  const [dragOver, setDragOver] = useState(false);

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

  return (
    <main className="launcher-wrap">
      <section className="hero-banner">
        <div className="hero-badge">
          <Sparkles size={13} />
          استودیو اختصاصی زیرنویس — ۱۰۰٪ آفلاین و روی دستگاه
        </div>
        <h1>زیرنویس هوشمند بساز، ترجمه کن، استایل بده و مستقیم روی ویدیو بچسبان</h1>
        <p>
          پشتیبانی از ۷۵ زبان گفتار (TinyASR)، مترجم آفلاین ۸۲ زبان (TinyTranslate)، تایم‌لاین تعاملی، حالت کارائوکه و ریلز ۹:۱۶، و خروجی SRT / ASS / ویدیوی هاردساب بدون هیچ سرور یا هزینه API.
        </p>
      </section>

      <section className="launcher-card">
        <div className="launcher-tabs">
          <button
            type="button"
            className={tab === 'auto' ? 'active' : ''}
            onClick={() => setTab('auto')}
            disabled={isBusy}
          >
            <Captions size={16} />
            ساخت خودکار از ویدیو / صدا
          </button>
          <button
            type="button"
            className={tab === 'import' ? 'active' : ''}
            onClick={() => setTab('import')}
            disabled={isBusy}
          >
            <FileText size={16} />
            ورود فایل SRT / VTT / ASS
          </button>
        </div>

        {tab === 'auto' ? (
          <div className="launcher-body">
            <div className="form-grid-2">
              <label className="field">
                <span>زبان گفتار ویدیو</span>
                <select value={speechLang} onChange={(e) => setSpeechLang(e.target.value)} disabled={isBusy}>
                  {QUICK_ASR_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>الگوی طول خطوط زیرنویس</span>
                <select
                  value={segmentPreset}
                  onChange={(e) => setSegmentPreset(e.target.value as CueSegmentPreset)}
                  disabled={isBusy}
                >
                  <option value="standard">استاندارد (فیلم، یوتیوب، دوره آموزشی)</option>
                  <option value="short">کوتاه و تمیز (تک‌خطی خوانا)</option>
                  <option value="reels">ریلز / تیک‌تاک / شورتس (پرانرژی ۲-۴ کلمه)</option>
                </select>
              </label>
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
                  بلافاصله پس از استخراج، زیرنویس را آفلاین ترجمه کن
                </span>
              </label>

              {autoTranslate && (
                <div className="form-grid-2" style={{ marginTop: 10 }}>
                  <label className="field">
                    <span>ترجمه به زبان</span>
                    <select
                      value={translateTarget}
                      onChange={(e) => setTranslateTarget(e.target.value)}
                      disabled={isBusy}
                    >
                      {TRANSLATE_LANGS.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.nameFa} ({l.nativeName})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>حالت نمایش</span>
                    <select
                      value={bilingual ? 'bi' : 'mono'}
                      onChange={(e) => setBilingual(e.target.value === 'bi')}
                      disabled={isBusy}
                    >
                      <option value="mono">تک‌زبانه (فقط زبان مقصد)</option>
                      <option value="bi">دوزبانه (ترجمه + زبان اصلی)</option>
                    </select>
                  </label>
                </div>
              )}
            </div>

            {!isBusy ? (
              <>
                <div
                  className={`dropzone ${dragOver ? 'drag-over' : ''}`}
                  onClick={() => mediaInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) handlePickedMedia(f);
                  }}
                >
                  <div className="drop-icon">
                    <Upload size={26} />
                  </div>
                  <strong>انتخاب یا کشیدن ویدیو / فایل صوتی</strong>
                  <span>MP4, MOV, WebM, MKV, MP3, WAV, M4A, OGG — پردازش کاملاً آفلاین</span>
                </div>

                <div className="launcher-alt-row">
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => manualVideoRef.current?.click()}
                  >
                    <Film size={14} />
                    یا باز کردن ویدیو برای زیرنویس‌نویسی دستی (بدون تشخیص گفتار)
                  </button>
                </div>
              </>
            ) : (
              <div className="busy-stage-box">
                <div className="progress-meta">
                  <strong>{busyStage}</strong>
                  <span>{Math.round(busyRatio * 100)}٪</span>
                </div>
                <div className="progress-bar">
                  <div style={{ width: `${Math.max(4, Math.round(busyRatio * 100))}%` }} />
                </div>
                {busyPartial && (
                  <p className="partial-preview" dir="auto">
                    {busyPartial.slice(-180)}
                  </p>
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
          </div>
        ) : (
          <div className="launcher-body">
            <p className="muted-p">
              اگر فایل زیرنویس آماده (`.srt`، `.vtt` یا `.ass`) دارید، اینجا باز کنید تا زمان‌بندی را اصلاح کنید، آفلاین ترجمه کنید یا روی ویدیو بچسبانید.
            </p>
            <div className="form-grid-2">
              <button type="button" className="pick-tile" onClick={() => subInputRef.current?.click()}>
                <FileText size={22} />
                <strong>{pendingSubFile ? pendingSubFile.name : '۱. انتخاب فایل زیرنویس (.srt / .vtt / .ass)'}</strong>
                <span>اجباری</span>
              </button>
              <button type="button" className="pick-tile" onClick={() => pairVideoRef.current?.click()}>
                <Film size={22} />
                <strong>{pendingPairVideo ? pendingPairVideo.name : '۲. انتخاب ویدیوی همراه (اختیاری)'}</strong>
                <span>برای پیش‌نمایش و هاردساب</span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary full"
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

        {errorMsg && <div className="error-banner" style={{ margin: '0 18px 18px' }}>{errorMsg}</div>}
      </section>

      {/* Recent Projects */}
      {projects.length > 0 && (
        <section className="recent-section">
          <div className="recent-head">
            <h2>پروژه‌های ذخیره‌شده ({projects.length})</h2>
            <span>ذخیره محلی در دستگاه شما</span>
          </div>
          <div className="projects-grid">
            {projects.map((p) => (
              <div key={p.id} className="project-card" onClick={() => onOpenProject(p)}>
                <div className="project-card-top">
                  <div className="project-icon">
                    <Film size={18} />
                  </div>
                  <div className="project-meta">
                    <h3>{p.title}</h3>
                    <div className="project-tags">
                      <span>{p.cues.length} خط</span>
                      <span><Clock size={11} /> {formatShortTime(p.durationSec)}</span>
                      <span>{getLangLabel(p.language)}</span>
                      {p.translatedLang && <span className="accent-tag">→ {p.translatedLang.toUpperCase()}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn danger"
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
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
};
