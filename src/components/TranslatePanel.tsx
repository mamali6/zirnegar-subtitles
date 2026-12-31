import React, { useRef, useState } from 'react';
import { ArrowLeftRight, BookMarked, CheckCircle2, Languages, Plus, RotateCcw, StopCircle, Trash2 } from 'lucide-react';
import type { DownloadProgress, SubtitleCue, SubtitleProject } from '../types';
import { normalizeTranslateLang, TRANSLATE_LANGS } from '../translate/languages';
import { type GlossaryEntry, loadGlossary, saveGlossary } from '../translate/glossary';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { useI18n } from '../i18n';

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
  const { isEn, tr } = useI18n();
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
            <h3>{tr('ترجمه آفلاین زیرنویس (TinyTranslate — ۸۲ زبان)', 'Offline Subtitle Translator (TinyTranslate — 82 Languages)')}</h3>
            <p>{tr('تمام خطوط زیرنویس بدون نیاز به اینترنت و API روی دستگاه شما ترجمه می‌شوند.', 'Translate every subtitle cue 100% locally on your device — no internet or API key required.')}</p>
          </div>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span>{tr('زبان مبدأ (زیرنویس فعلی)', 'Source Language')}</span>
            <select value={srcLang} onChange={(e) => setSrcLang(e.target.value)} disabled={busy}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {isEn ? `${l.nameEn} (${l.nativeName})` : `${l.nameFa} (${l.nativeName})`}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{tr('زبان مقصد ترجمه', 'Target Language')}</span>
            <select value={tgtLang} onChange={(e) => setTgtLang(e.target.value)} disabled={busy}>
              {TRANSLATE_LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {isEn ? `${l.nameEn} (${l.nativeName})` : `${l.nameFa} (${l.nativeName})`}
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
            <strong>{tr('تک‌زبانه (جایگزینی)', 'Single Language (Replace)')}</strong>
            <span>{tr('متن زیرنویس به زبان مقصد ترجمه می‌شود (نسخه اصلی محفوظ می‌ماند)', 'Replace subtitle text with translation (original is safely backed up)')}</span>
          </button>
          <button
            type="button"
            className={`mode-choice ${mode === 'bilingual' ? 'active' : ''}`}
            onClick={() => setMode('bilingual')}
            disabled={busy}
          >
            <strong>{tr('دوزبانه حرفه‌ای', 'Pro Bilingual Mode')}</strong>
            <span>{tr('هر دو زبان روی هم با رنگ و سایز قابل تنظیم در استایل و ویدیو', 'Show both languages stacked with custom colors & sizes')}</span>
          </button>
        </div>

        <div className="field">
          <span>{tr('لحن ترجمه', 'Translation Tone')}</span>
          <div className="seg-group full">
            <button type="button" className={formality === 0 ? 'active' : ''} onClick={() => setFormality(0)}>
              {tr('خودکار', 'Auto')}
            </button>
            <button type="button" className={formality === 2 ? 'active' : ''} onClick={() => setFormality(2)}>
              {tr('محاوره‌ای / فیلمی', 'Casual / Movie')}
            </button>
            <button type="button" className={formality === 4 ? 'active' : ''} onClick={() => setFormality(4)}>
              {tr('رسمی / آموزشی', 'Formal / Educational')}
            </button>
          </div>
        </div>

        {progress && (
          <div className="progress-box">
            <div className="progress-meta">
              <span>{tr(`در حال ترجمه خط ${progress.done} از ${progress.total}...`, `Translating cue ${progress.done} of ${progress.total}...`)}</span>
              <span>{Math.round((progress.done / Math.max(1, progress.total)) * 100)}%</span>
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
              {tr(`ترجمه کل ${project.cues.length} خط زیرنویس`, `Translate All ${project.cues.length} Cues`)}
            </button>
          ) : (
            <button type="button" className="btn btn-danger full" onClick={() => abortRef.current?.abort()}>
              <StopCircle size={16} />
              {tr('توقف ترجمه', 'Stop Translation')}
            </button>
          )}
        </div>
      </div>

      {/* Glossary / Do-Not-Translate Terms */}
      <div className="section-card">
        <div className="section-head compact">
          <BookMarked size={16} />
          <div>
            <h3>{tr('واژه‌نامه و عدم ترجمهٔ اسم‌ها (Glossary)', 'Glossary & Do-Not-Translate Terms')}</h3>
            <p>{tr('اسم افراد، برندها یا اصطلاحات فنی (مثل React یا نام شخصیت) را وارد کنید تا ترجمه خرابشان نکند.', 'Protect brand names, people, or technical terms from being altered during translation.')}</p>
          </div>
        </div>

        <div className="inline-form">
          <input
            type="text"
            dir="auto"
            placeholder={tr('کلمه مبدأ (مثلاً Docker)', 'Source term (e.g. Docker)')}
            value={newSrcTerm}
            onChange={(e) => setNewSrcTerm(e.target.value)}
          />
          <input
            type="text"
            dir="auto"
            placeholder={tr('معادل دلخواه (خالی = حفظ عین کلمه)', 'Replacement (blank = keep exact)')}
            value={newTgtTerm}
            onChange={(e) => setNewTgtTerm(e.target.value)}
          />
          <button type="button" className="btn btn-sm btn-primary" onClick={addGlossaryTerm}>
            <Plus size={14} />
            {tr('افزودن', 'Add')}
          </button>
        </div>

        {glossary.length > 0 && (
          <div className="glossary-chips">
            {glossary.map((g) => (
              <span key={g.id} className="glossary-chip">
                <strong>{g.source}</strong>
                <span>→</span>
                <span>{g.target}</span>
                <button type="button" onClick={() => removeGlossaryTerm(g.id)} title={tr('حذف', 'Remove')}>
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
            <span>{tr(`نسخهٔ زبان اصلی ذخیره شده است (${project.originalCues.length} خط)`, `Original language backup saved (${project.originalCues.length} cues)`)}</span>
          </div>
          <div className="btn-row wrap">
            <button type="button" className="btn btn-sm btn-secondary" onClick={onRestoreOriginal} disabled={busy}>
              <RotateCcw size={14} />
              {tr('بازگردانی زبان اصلی', 'Restore Original')}
            </button>
            {project.cues.some((c) => c.secondaryText) && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={onSwapBilingualLines} disabled={busy}>
                <ArrowLeftRight size={14} />
                {tr('جابه‌جایی ترتیب دو زبان', 'Swap Bilingual Order')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
