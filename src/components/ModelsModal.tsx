import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, Download, HardDrive, Languages, Trash2, X } from 'lucide-react';
import type { DownloadProgress } from '../types';
import { MODELS } from '../engine/models';
import { tinyASREngine } from '../engine/tinyasrEngine';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { formatBytesFa, inspectStorageUsage, type StorageReport } from '../utils/storageStats';

interface ModelsModalProps {
  downloadProgress: DownloadProgress | null;
  projectCount: number;
  onClose: () => void;
  onDownloadProgress: (p: DownloadProgress | null) => void;
}

export const ModelsModal: React.FC<ModelsModalProps> = ({
  downloadProgress,
  projectCount,
  onClose,
  onDownloadProgress,
}) => {
  const [cachedAsr, setCachedAsr] = useState<string[]>([]);
  const [enFaReady, setEnFaReady] = useState(false);
  const [storage, setStorage] = useState<StorageReport | null>(null);
  const [busyKey, setBusyKey] = useState('');
  const [msg, setMsg] = useState('');

  const refresh = async () => {
    const [asrList, ttOk, st] = await Promise.all([
      tinyASREngine.getCachedModels(),
      tinyTranslateEngine.isEnFaCached(),
      inspectStorageUsage(),
    ]);
    setCachedAsr(asrList);
    setEnFaReady(ttOk);
    setStorage(st);
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleDownloadAsr = async (file: string) => {
    setBusyKey(file);
    setMsg('');
    try {
      await tinyASREngine.ensureModel(file, (p) => onDownloadProgress(p));
      await refresh();
      setMsg(`مدل ${file} با موفقیت ذخیره شد و کاملاً آفلاین در دسترس است.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'خطا در دانلود مدل');
    } finally {
      onDownloadProgress(null);
      setBusyKey('');
    }
  };

  const handleDownloadEnFa = async () => {
    setBusyKey('tt-en-fa');
    setMsg('');
    try {
      await tinyTranslateEngine.prepareOfflineEnFa((p) => onDownloadProgress(p));
      await refresh();
      setMsg('پک مترجم آفلاین انگلیسی ↔ فارسی آماده شد.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'خطا در دانلود مترجم');
    } finally {
      onDownloadProgress(null);
      setBusyKey('');
    }
  };

  const handleClearSingleCache = async (name: string) => {
    if (typeof caches !== 'undefined') {
      await caches.delete(name);
    }
    await refresh();
    setMsg('کش انتخاب‌شده پاکسازی شد.');
  };

  const handleClearAll = async () => {
    await Promise.all([tinyASREngine.clearModelCache(), tinyTranslateEngine.clearCache()]);
    await refresh();
    setMsg('کش مدل‌های دانلودشده پاک شد.');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">
            <HardDrive size={18} />
            <h2>مدیریت مدل‌های آفلاین و فضای حافظه</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-content">
          {downloadProgress && (
            <div className="progress-banner">
              <div className="progress-row">
                <span>
                  {downloadProgress.phase === 'downloading'
                    ? 'در حال دانلود پرسرعت (تکه‌ای و قابل ادامه):'
                    : 'در حال بارگذاری در حافظه:'}{' '}
                  <strong>{downloadProgress.modelName}</strong>
                </span>
                <strong>
                  {(downloadProgress.loaded / 1e6).toFixed(1)} / {(downloadProgress.total / 1e6).toFixed(1)} MB (
                  {Math.min(100, Math.round((downloadProgress.loaded / Math.max(1, downloadProgress.total)) * 100))}٪)
                </strong>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.min(100, Math.round((downloadProgress.loaded / Math.max(1, downloadProgress.total)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Storage Manager Card */}
          {storage && (
            <div className="section-card">
              <div className="section-head compact">
                <Database size={16} />
                <h3>مدیریت فضای حافظه دستگاه</h3>
              </div>
              <div className="progress-meta">
                <span>
                  فضای کل مصرفی ({projectCount} پروژه + کش مدل‌ها):{' '}
                  <strong>{formatBytesFa(storage.totalUsedBytes)}</strong>
                </span>
                {storage.quotaBytes > 0 && (
                  <span className="muted-p">سهمیه: {formatBytesFa(storage.quotaBytes)}</span>
                )}
              </div>
              {storage.cachesBreakdown.length > 0 && (
                <div className="models-list">
                  {storage.cachesBreakdown.map((c) => (
                    <div key={c.name} className="model-item-row">
                      <div>
                        <strong>{c.label}</strong>
                        <span className="sub">
                          {formatBytesFa(c.bytes)} ({c.entries} فایل کش‌شده)
                        </span>
                      </div>
                      {!c.name.startsWith('zirnegar-app-') && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => handleClearSingleCache(c.name)}
                        >
                          <Trash2 size={13} />
                          پاکسازی
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="section-card">
            <div className="section-head compact">
              <Languages size={16} />
              <h3>مترجم آفلاین TinyTranslate (انگلیسی ↔ فارسی)</h3>
            </div>
            <p className="muted-p">
              با دانلود یک‌باره این بسته (~۴۸ مگابایت)، ترجمه تمام زیرنویس‌ها بین فارسی و انگلیسی حتی در حالت هواپیما انجام می‌شود.
            </p>
            <div className="model-item-row">
              <div>
                <strong>پک دوطرفه انگلیسی ↔ فارسی</strong>
                <span className="sub">شامل هسته مشترک + واژگان و مدل‌های EN/FA</span>
              </div>
              {enFaReady ? (
                <span className="ready-pill">
                  <CheckCircle2 size={14} /> آماده آفلاین
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={Boolean(busyKey)}
                  onClick={handleDownloadEnFa}
                >
                  <Download size={14} />
                  {busyKey === 'tt-en-fa' ? 'در حال دانلود...' : 'دانلود آفلاین'}
                </button>
              )}
            </div>
          </div>

          <div className="section-card">
            <div className="section-head compact">
              <HardDrive size={16} />
              <h3>مدل‌های تشخیص گفتار ویدیو (TinyASR)</h3>
            </div>
            <div className="models-list">
              {MODELS.filter((m) => m.featured).map((m) => {
                const isCached = cachedAsr.includes(m.file);
                return (
                  <div key={m.file} className="model-item-row">
                    <div>
                      <strong>{m.nameFa}</strong>
                      <span className="sub">
                        {m.file} — {m.mb} MB
                      </span>
                    </div>
                    {isCached ? (
                      <span className="ready-pill">
                        <CheckCircle2 size={14} /> آماده آفلاین
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleDownloadAsr(m.file)}
                      >
                        <Download size={14} />
                        {busyKey === m.file ? 'در حال دانلود...' : 'دانلود'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {msg && <div className="inline-toast">{msg}</div>}

          <div className="modal-foot">
            <button type="button" className="btn btn-sm btn-danger-soft" onClick={handleClearAll}>
              <Trash2 size={14} />
              پاک کردن همه کش مدل‌ها
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
              بستن
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
