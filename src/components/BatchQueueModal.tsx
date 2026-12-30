import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, FileArchive, Languages, Layers, StopCircle, Upload, X } from 'lucide-react';
import type { DownloadProgress } from '../types';
import { buildSubtitleCues, cuesToSrt, isSubtitleFile, parseSubtitleText } from '../subtitles/formats';
import { tinyASREngine } from '../engine/tinyasrEngine';
import { TRANSLATE_LANGS } from '../translate/languages';
import { loadGlossary } from '../translate/glossary';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { createZipBlob, type ZipEntryInput } from '../utils/zipExport';
import { downloadBlobSmart } from '../utils/fileDownload';

interface BatchQueueModalProps {
  onClose: () => void;
  onDownloadProgress: (p: DownloadProgress | null) => void;
}

interface QueueItem {
  file: File;
  status: 'pending' | 'working' | 'done' | 'error';
  message?: string;
  outputName?: string;
  outputText?: string;
}

export const BatchQueueModal: React.FC<BatchQueueModalProps> = ({ onClose, onDownloadProgress }) => {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [srcLang, setSrcLang] = useState('en');
  const [tgtLang, setTgtLang] = useState('fa');
  const [bilingual, setBilingual] = useState(false);
  const [bidiFix, setBidiFix] = useState(true);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    const added: QueueItem[] = Array.from(fileList).map((f) => ({
      file: f,
      status: 'pending',
    }));
    setItems((prev) => [...prev, ...added]);
  };

  const handleRunBatch = async () => {
    if (!items.length || running) return;
    setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    const glossary = loadGlossary();

    const updated = [...items];
    for (let i = 0; i < updated.length; i++) {
      if (ac.signal.aborted) break;
      const item = updated[i];
      if (item.status === 'done') continue;

      updated[i] = { ...item, status: 'working', message: 'در حال پردازش...' };
      setItems([...updated]);

      try {
        let cues = [];
        let baseName = item.file.name.replace(/\.[^.]+$/, '');

        if (isSubtitleFile(item.file)) {
          const text = await item.file.text();
          cues = parseSubtitleText(text);
          if (!cues.length) throw new Error('زیرنویس معتبری یافت نشد');
          if (srcLang !== tgtLang) {
            cues = await tinyTranslateEngine.translateSubtitles(cues, srcLang, tgtLang, {
              bilingual,
              glossary,
              signal: ac.signal,
              onDownload: (p) => onDownloadProgress(p),
              onProgress: (d, t) => {
                updated[i] = { ...updated[i], message: `ترجمه خط ${d} از ${t}` };
                setItems([...updated]);
              },
            });
          }
          baseName = `${baseName}.${tgtLang}`;
        } else {
          const res = await tinyASREngine.transcribeFile(item.file, srcLang === 'auto' ? 'auto' : srcLang, {
            onDownload: (p) => onDownloadProgress(p),
            onProgress: (r) => {
              updated[i] = { ...updated[i], message: `تبدیل صدا ${Math.round(r * 100)}٪` };
              setItems([...updated]);
            },
          });
          cues = buildSubtitleCues(res.words, res.durationSec, 'standard');
          const actualSrc = (res.language || srcLang).split('-')[0].toLowerCase();
          if (tgtLang && actualSrc !== tgtLang) {
            cues = await tinyTranslateEngine.translateSubtitles(cues, actualSrc, tgtLang, {
              bilingual,
              glossary,
              signal: ac.signal,
              onDownload: (p) => onDownloadProgress(p),
              onProgress: (d, t) => {
                updated[i] = { ...updated[i], message: `ترجمه خط ${d} از ${t}` };
                setItems([...updated]);
              },
            });
            baseName = `${baseName}.${tgtLang}`;
          }
        }

        const srtText = cuesToSrt(cues, 'translated-top', bidiFix);
        updated[i] = {
          ...item,
          status: 'done',
          message: `${cues.length} خط آماده`,
          outputName: `${baseName}.srt`,
          outputText: srtText,
        };
      } catch (err) {
        updated[i] = {
          ...item,
          status: 'error',
          message: err instanceof Error ? err.message : 'خطا',
        };
      }
      onDownloadProgress(null);
      setItems([...updated]);
    }

    setRunning(false);
    abortRef.current = null;
  };

  const completedEntries: ZipEntryInput[] = items
    .filter((i) => i.status === 'done' && i.outputName && i.outputText)
    .map((i) => ({ name: i.outputName!, content: i.outputText! }));

  const handleDownloadZip = async () => {
    if (!completedEntries.length) return;
    const blob = createZipBlob(completedEntries);
    await downloadBlobSmart(blob, `zirnegar-batch-${completedEntries.length}-subs.zip`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">
            <Layers size={18} />
            <h2>پردازش دسته‌ای (ترجمه یا زیرنویس همزمان چند فایل + خروجی ZIP)</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-content">
          <p className="muted-p">
            چند فایل `.srt` / `.vtt` / `.ass` (یا چند کلیپ ویدیو/صوت) انتخاب کنید تا همه پشت‌سرهم آفلاین ترجمه یا زیرنویس شوند و یکجا در یک فایل ZIP تحویل بگیرید.
          </p>

          <div className="form-grid-2">
            <label className="field">
              <span>زبان مبدأ فایل‌ها</span>
              <select value={srcLang} onChange={(e) => setSrcLang(e.target.value)} disabled={running}>
                {TRANSLATE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nameFa} ({l.nativeName})
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>زبان مقصد ترجمه</span>
              <select value={tgtLang} onChange={(e) => setTgtLang(e.target.value)} disabled={running}>
                {TRANSLATE_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nameFa} ({l.nativeName})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="toggle-row">
            <label className="switch-label">
              <input type="checkbox" checked={bilingual} onChange={(e) => setBilingual(e.target.checked)} disabled={running} />
              <span>خروجی دوزبانه (ترجمه + متن اصلی)</span>
            </label>
            <label className="switch-label">
              <input type="checkbox" checked={bidiFix} onChange={(e) => setBidiFix(e.target.checked)} disabled={running} />
              <span>اصلاح راست‌به‌چپ (BiDi/RLM) برای VLC و تلویزیون</span>
            </label>
          </div>

          <div className="dropzone" onClick={() => !running && fileInputRef.current?.click()}>
            <div className="dropzone-icon">
              <Upload size={20} />
            </div>
            <div className="dropzone-title">انتخاب چند فایل SRT / VTT / ASS یا ویدیو</div>
            <div className="dropzone-sub">امکان انتخاب همزمان ۱۰+ فایل (ترجمه با واژه‌نامه اختصاصی شما)</div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".srt,.vtt,.ass,.ssa,video/*,audio/*"
            hidden
            onChange={(e) => {
              handleAddFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {items.length > 0 && (
            <div className="models-list">
              {items.map((item, idx) => (
                <div key={`${item.file.name}-${idx}`} className="model-item-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.file.name}
                    </strong>
                    <span className="sub">{item.message || 'در صف انتظار'}</span>
                  </div>
                  {item.status === 'done' ? (
                    <span className="ready-pill">
                      <CheckCircle2 size={13} /> آماده
                    </span>
                  ) : (
                    <span className="qc-chip">{item.status === 'working' ? 'در حال کار...' : item.status === 'error' ? 'خطا' : 'صف'}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="btn-row wrap">
            {!running ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!items.length}
                onClick={handleRunBatch}
              >
                <Languages size={15} />
                شروع پردازش دسته‌ای ({items.length} فایل)
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={() => abortRef.current?.abort()}
              >
                <StopCircle size={15} />
                توقف صف
              </button>
            )}

            {completedEntries.length > 0 && (
              <button type="button" className="btn btn-accent" onClick={handleDownloadZip}>
                <FileArchive size={15} />
                <Download size={14} />
                دانلود همه (ZIP)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
