import React, { useRef, useState } from 'react';
import { ArrowLeftRight, BookMarked, CheckCircle2, Languages, Plus, RotateCcw, StopCircle, Trash2 } from 'lucide-react';
import type { DownloadProgress, SubtitleCue, SubtitleProject } from '../types';
import { normalizeTranslateLang, TRANSLATE_LANGS } from '../translate/languages';
import { type GlossaryEntry, loadGlossary, saveGlossary } from '../translate/glossary';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';

interface TranslatePanelProps {
  project: SubtitleProject;
  onApplyTranslation: (patch: {
    cues: SubtitleCue[];
    originalCues: SubtitleCue[];
    translatedLang: string;
    bilingualMode: boolean;
  }) => void;
  onRestoreOriginal: () => void;
  onSwapBilingualLines: () => void;
  onDownloadProgress: (p: DownloadProgress | null) => void;
}

export const TranslatePanel: React.FC<TranslatePanelProps> = ({
  project,
  onApplyTranslation,
  onRestoreOriginal,
  onSwapBilingualLines,
  onDownloadProgress,
}) => {
  const defaultSrc = normalizeTranslateLang(project.language || 'en');
  const [srcLang, setSrcLang] = useState(defaultSrc);
  const [tgtLang, setTgtLang] = useState(defaultSrc === 'fa' ? 'en' : 'fa');
  const [mode, setMode] = useState<'mono' | 'bilingual'>(project.bilingualMode ? 'bilingual' : 'mono');
  const [formality, setFormality] = useState<0 | 2 | 4>(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');

  // Translation Glossary / Do-Not-Translate Terms
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => loadGlossary());
  const [newSrcTerm, setNewSrcTerm] = useState('');
  const [newTgtTerm, setNewTgtTerm] = useState('');

  const abortRef = useRef<AbortController | null>(null);

  const addGlossaryTerm = () => {
    const src = newSrcTerm.trim();
    if (!src) return;
    const entry: GlossaryEntry = {
      id: `g_${Date.now()}`,
      source: src,
      target: newTgtTerm.trim() || src,
    };
    const next = [entry, ...glossary];
    setGlossary(next);
    saveGlossary(next);
    setNewSrcTerm('');
    setNewTgtTerm('');
  };

  const removeGlossaryTerm = (id: string) => {
    const next = glossary.filter((g) => g.id !== id);
    setGlossary(next);
    saveGlossary(next);
  };

  const handleTranslateAll = async () => {
    const baseCues = project.originalCues && project.originalCues.length ? project.originalCues : project.cues;
    if (!baseCues.length) {
      setError('زیرنویسی برای ترجمه وجود ندارد.');
      return;
    }
    if (srcLang === tgtLang) {
      setError('زبان مبدأ و مقصد یکسان است.');
      return;
    }

    setError('');
    setBusy(true);
    setProgress({ done: 0, total: baseCues.length });
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const translated = await tinyTranslateEngine.translateSubtitles(baseCues, srcLang, tgtLang, {
        bilingual: mode === 'bilingual',
        formality,
        glossary,
        signal: ac.signal,
        onDownload: (p) => onDownloadProgress(p),
        onProgress: (done, total) => setProgress({ done, total }),
      });

      onApplyTranslation({
        cues: translated,
        originalCues: baseCues,
        translatedLang: tgtLang,
        bilingualMode: mode === 'bilingual',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ترجمه زیرنویس');
    } finally {
      onDownloadProgress(null);
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <div className="panel-body">
      <div className="section-card">
        <div className="section-head">
          <Languages size={17} />
          <div>
            <h3>ترجمه آفلاین زیرنویس (TinyTranslate — ۸۲ زبان)</h3>
            <p>تمام خطوط زیرنویس بدون نیاز به اینترنت و API روی دستگاه شما ترجمه می‌شوند.</p>
          </div>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span>زبان مبدأ (زیرنویس فعلی)</span>
            <select value={srcLang} onChange={(e) => setSrcLang(e.target.value)} disabled={busy}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nameFa} ({l.nativeName})
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>زبان مقصد ترجمه</span>
            <select value={tgtLang} onChange={(e) => setTgtLang(e.target.value)} disabled={busy}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nameFa} ({l.nativeName})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mode-cards-2">
          <button
            type="button"
            className={`mode-choice ${mode === 'mono' ? 'active' : ''}`}
            onClick={() => setMode('mono')}
            disabled={busy}
          >
            <strong>تک‌زبانه (جایگزینی)</strong>
            <span>متن زیرنویس به زبان مقصد ترجمه می‌شود (نسخه اصلی محفوظ می‌ماند)</span>
          </button>
          <button
            type="button"
            className={`mode-choice ${mode === 'bilingual' ? 'active' : ''}`}
            onClick={() => setMode('bilingual')}
            disabled={busy}
          >
            <strong>دوزبانه حرفه‌ای</strong>
            <span>هر دو زبان روی هم با رنگ و سایز قابل تنظیم در استایل و ویدیو</span>
          </button>
        </div>

        <div className="field">
          <span>لحن ترجمه</span>
          <div className="seg-group full">
            <button type="button" className={formality === 0 ? 'active' : ''} onClick={() => setFormality(0)}>
              خودکار
            </button>
            <button type="button" className={formality === 2 ? 'active' : ''} onClick={() => setFormality(2)}>
              محاوره‌ای / فیلمی
            </button>
            <button type="button" className={formality === 4 ? 'active' : ''} onClick={() => setFormality(4)}>
              رسمی / آموزشی
            </button>
          </div>
        </div>

        {progress && (
          <div className="progress-box">
            <div className="progress-meta">
              <span>در حال ترجمه خط {progress.done} از {progress.total}...</span>
              <span>{Math.round((progress.done / Math.max(1, progress.total)) * 100)}٪</span>
            </div>
            <div className="progress-bar">
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
          </div>
        )}

        {error && <div className="error-banner">{error}</div>}

        <div className="btn-row">
          {!busy ? (
            <button type="button" className="btn btn-primary full" onClick={handleTranslateAll}>
              <Languages size={16} />
              ترجمه کل {project.cues.length} خط زیرنویس
            </button>
          ) : (
            <button type="button" className="btn btn-danger full" onClick={() => abortRef.current?.abort()}>
              <StopCircle size={16} />
              توقف ترجمه
            </button>
          )}
        </div>
      </div>

      {/* Glossary / Do-Not-Translate Terms */}
      <div className="section-card">
        <div className="section-head compact">
          <BookMarked size={16} />
          <div>
            <h3>واژه‌نامه و عدم ترجمهٔ اسم‌ها (Glossary)</h3>
            <p>اسم افراد، برندها یا اصطلاحات فنی (مثل React یا نام شخصیت) را وارد کنید تا ترجمه خرابشان نکند.</p>
          </div>
        </div>

        <div className="inline-form">
          <input
            type="text"
            dir="auto"
            placeholder="کلمه مبدأ (مثلاً Docker)"
            value={newSrcTerm}
            onChange={(e) => setNewSrcTerm(e.target.value)}
          />
          <input
            type="text"
            dir="auto"
            placeholder="معادل دلخواه (خالی = حفظ عین کلمه)"
            value={newTgtTerm}
            onChange={(e) => setNewTgtTerm(e.target.value)}
          />
          <button type="button" className="btn btn-sm btn-primary" onClick={addGlossaryTerm}>
            <Plus size={14} />
            افزودن
          </button>
        </div>

        {glossary.length > 0 && (
          <div className="glossary-chips">
            {glossary.map((g) => (
              <span key={g.id} className="glossary-chip">
                <strong>{g.source}</strong>
                <span>→</span>
                <span>{g.target}</span>
                <button type="button" onClick={() => removeGlossaryTerm(g.id)} title="حذف">
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {project.originalCues && project.originalCues.length > 0 && (
        <div className="section-card success-tint">
          <div className="section-head compact">
            <CheckCircle2 size={16} />
            <span>نسخهٔ زبان اصلی ذخیره شده است ({project.originalCues.length} خط)</span>
          </div>
          <div className="btn-row wrap">
            <button type="button" className="btn btn-sm btn-secondary" onClick={onRestoreOriginal} disabled={busy}>
              <RotateCcw size={14} />
              بازگردانی زبان اصلی
            </button>
            {project.cues.some((c) => c.secondaryText) && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={onSwapBilingualLines} disabled={busy}>
                <ArrowLeftRight size={14} />
                جابه‌جایی ترتیب دو زبان
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
