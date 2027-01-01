import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, Download, HardDrive, Languages, RefreshCw, Trash2, X } from 'lucide-react';
import type { DownloadProgress } from '../types';
import { MODELS } from '../engine/models';
import { tinyASREngine } from '../engine/tinyasrEngine';
import { tinyTranslateEngine } from '../translate/tinytranslateEngine';
import { formatBytesFa, inspectStorageUsage, type StorageReport } from '../utils/storageStats';
import {
  getNativeYtDlpVersion,
  isAndroidDownloaderAvailable,
  updateNativeYtDlp,
} from '../utils/nativeDownloader';
import { useI18n } from '../i18n';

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
  const { isEn, tr } = useI18n();
  const [cachedAsr, setCachedAsr] = useState<string[]>([]);
  const [enFaReady, setEnFaReady] = useState(false);
  const [storage, setStorage] = useState<StorageReport | null>(null);
  const [busyKey, setBusyKey] = useState('');
  const [msg, setMsg] = useState('');
  const hasNativeDownloader = isAndroidDownloaderAvailable();
  const [ytDlpVer, setYtDlpVer] = useState(() => (hasNativeDownloader ? getNativeYtDlpVersion() : ''));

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

  const handleUpdateYtDlp = async () => {
    setBusyKey('yt-dlp-update');
    setMsg('');
    try {
      const res = await updateNativeYtDlp();
      if (res.version) setYtDlpVer(res.version);
      if (res.status === 'done') {
        setMsg(
          tr(
            `موتور دانلود (yt-dlp) با موفقیت به نسخه ${res.version || 'جدید'} آپدیت شد.`,
            `Video downloader engine (yt-dlp) updated to ${res.version || 'latest'}.`
          )
        );
      } else if (res.status === 'up_to_date') {
        setMsg(
          tr(
            `موتور دانلود هم‌اکنون به‌روز است (${res.version || 'آخرین نسخه'}).`,
            `Video downloader engine is already up to date (${res.version || 'latest'}).`
          )
        );
      } else {
        setMsg(
          res.message ||
            tr(
              'خطا در آپدیت موتور دانلود. لطفاً اتصال اینترنت یا فیلترشکن را بررسی کنید.',
              'Failed to update downloader engine. Check your internet / VPN connection.'
            )
        );
      }
    } finally {
      setBusyKey('');
    }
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
            <h2>{tr('مدیریت مدل‌های آفلاین و فضای حافظه', 'Offline Models & Device Storage')}</h2>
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
                    ? tr('در حال دانلود پرسرعت (تکه‌ای و قابل ادامه):', 'Fast chunked download (resumable):')
                    : tr('در حال بارگذاری در حافظه:', 'Loading into memory:')}{' '}
                  <strong>{downloadProgress.modelName}</strong>
                </span>
                <strong>
                  {(downloadProgress.loaded / 1e6).toFixed(1)} / {(downloadProgress.total / 1e6).toFixed(1)} MB (
                  {Math.min(100, Math.round((downloadProgress.loaded / Math.max(1, downloadProgress.total)) * 100))}%)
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
                <h3>{tr('مدیریت فضای حافظه دستگاه', 'Device Storage Usage')}</h3>
              </div>
              <div className="progress-meta">
                <span>
                  {tr(`فضای کل مصرفی (${projectCount} پروژه + کش مدل‌ها):`, `Total Used (${projectCount} projects + cached models):`)}{' '}
                  <strong>{formatBytesFa(storage.totalUsedBytes)}</strong>
                </span>
                {storage.quotaBytes > 0 && (
                  <span className="muted-p">{tr('سهمیه:', 'Quota:')} {formatBytesFa(storage.quotaBytes)}</span>
                )}
              </div>
              {storage.cachesBreakdown.length > 0 && (
                <div className="models-list">
                  {storage.cachesBreakdown.map((c) => (
                    <div key={c.name} className="model-item-row">
                      <div>
                        <strong>{c.label}</strong>
                        <span className="sub">
                          {formatBytesFa(c.bytes)} ({c.entries} {tr('فایل کش‌شده', 'cached files')})
                        </span>
                      </div>
                      {!c.name.startsWith('zirnegar-app-') && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => handleClearSingleCache(c.name)}
                        >
                          <Trash2 size={13} />
                          {tr('پاکسازی', 'Clear')}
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
              <h3>{tr('مترجم آفلاین TinyTranslate (انگلیسی ↔ فارسی)', 'Offline Translator (English ↔ Persian)')}</h3>
            </div>
            <p className="muted-p">
              {tr(
                'با دانلود یک‌باره این بسته (~۴۸ مگابایت)، ترجمه تمام زیرنویس‌ها بین فارسی و انگلیسی حتی در حالت هواپیما انجام می‌شود.',
                'Download once (~48 MB) to translate subtitles between English and Persian completely offline, even in airplane mode.'
              )}
            </p>
            <div className="model-item-row">
              <div>
                <strong>{tr('پک دوطرفه انگلیسی ↔ فارسی', 'English ↔ Persian Pack')}</strong>
                <span className="sub">{tr('شامل هسته مشترک + واژگان و مدل‌های EN/FA', 'Core engine + EN/FA translation models')}</span>
              </div>
              {enFaReady ? (
                <span className="ready-pill">
                  <CheckCircle2 size={14} /> {tr('آماده آفلاین', 'Offline Ready')}
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={Boolean(busyKey)}
                  onClick={handleDownloadEnFa}
                >
                  <Download size={14} />
                  {busyKey === 'tt-en-fa' ? tr('در حال دانلود...', 'Downloading...') : tr('دانلود آفلاین', 'Download Offline')}
                </button>
              )}
            </div>
          </div>

          <div className="section-card">
            <div className="section-head compact">
              <HardDrive size={16} />
              <h3>{tr('مدل‌های تشخیص گفتار ویدیو (TinyASR)', 'Speech Recognition Models (TinyASR)')}</h3>
            </div>
            <div className="models-list">
              {MODELS.filter((m) => m.featured).map((m) => {
                const isCached = cachedAsr.includes(m.file);
                return (
                  <div key={m.file} className="model-item-row">
                    <div>
                      <strong>{isEn ? m.name : m.nameFa}</strong>
                      <span className="sub">
                        {m.file} — {m.mb} MB
                      </span>
                    </div>
                    {isCached ? (
                      <span className="ready-pill">
                        <CheckCircle2 size={14} /> {tr('آماده آفلاین', 'Offline Ready')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleDownloadAsr(m.file)}
                      >
                        <Download size={14} />
                        {busyKey === m.file ? tr('در حال دانلود...', 'Downloading...') : tr('دانلود', 'Download')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {hasNativeDownloader && (
            <div className="section-card highlight-card">
              <div className="section-head compact">
                <RefreshCw size={16} />
                <h3>{tr('موتور دانلود لینک اینستاگرام و یوتیوب (yt-dlp)', 'Instagram & YouTube Link Engine (yt-dlp)')}</h3>
              </div>
              <p className="muted-p">
                {tr(
                  'مخصوص نسخه اندروید: اگر اینستاگرام یا یوتیوب ساختارش را تغییر داد، بدون نیاز به نصب نسخه جدید برنامه، موتور دانلود را از اینجا به‌روزرسانی کنید.',
                  'Android-only: If Instagram or YouTube changes its API, update the built-in yt-dlp engine here without reinstalling the app.'
                )}
              </p>
              <div className="model-item-row">
                <div>
                  <strong>{tr('موتور yt-dlp + FFmpeg بومی', 'Built-in yt-dlp + FFmpeg')}</strong>
                  <span className="sub">
                    {ytDlpVer
                      ? `${tr('نسخه فعلی:', 'Current version:')} ${ytDlpVer}`
                      : tr('آماده روی دستگاه', 'Ready on device')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={Boolean(busyKey)}
                  onClick={handleUpdateYtDlp}
                >
                  <RefreshCw size={14} className={busyKey === 'yt-dlp-update' ? 'spin-icon' : ''} />
                  {busyKey === 'yt-dlp-update'
                    ? tr('در حال بررسی...', 'Updating...')
                    : tr('آپدیت موتور', 'Update Engine')}
                </button>
              </div>
            </div>
          )}

          {msg && <div className="inline-toast">{msg}</div>}

          <div className="modal-foot">
            <button type="button" className="btn btn-sm btn-danger-soft" onClick={handleClearAll}>
              <Trash2 size={14} />
              {tr('پاک کردن همه کش مدل‌ها', 'Clear All Cached Models')}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
              {tr('بستن', 'Close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
