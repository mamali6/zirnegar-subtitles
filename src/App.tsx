import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Download,
  FileText,
  Film,
  FolderOpen,
  Globe,
  HardDrive,
  Languages,
  Layers,
  ListVideo,
  Menu,
  Moon,
  Palette,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import { useI18n } from './i18n';
import {
  type AspectRatioMode,
  type CanvasFitMode,
  DEFAULT_STYLE_CONFIG,
  type DownloadProgress,
  type SubtitleCue,
  type SubtitleProject,
  type SubtitleStyleConfig,
} from './types';
import { tinyASREngine } from './engine/tinyasrEngine';
import { normalizeTranslateLang } from './translate/languages';
import { tinyTranslateEngine } from './translate/tinytranslateEngine';
import {
  buildSubtitleCues,
  isSubtitleFile,
  isVideoFile,
  parseSubtitleText,
} from './subtitles/formats';
import {
  deleteProject,
  getProjectMedia,
  listProjects,
  saveProject,
  saveProjectMedia,
} from './storage/db';
import { downloadBlobSmart, downloadTextSmart, getAndroidBridge } from './utils/fileDownload';
import {
  isAndroidDownloaderAvailable,
  startNativeVideoDownload,
} from './utils/nativeDownloader';
import { applyDictionaryToCues, getAutoApplyDictionary } from './utils/customDictionary';
import { getDefaultBrandKitStyle } from './utils/savedStyles';
import { acquireWakeLock } from './utils/wakeLock';
import {
  LauncherView,
  type AutoSubtitleJobSpec,
  type LauncherMode,
  type LinkSubtitleJobSpec,
} from './components/LauncherView';
import { VideoStage } from './components/VideoStage';
import { CueEditorPanel } from './components/CueEditorPanel';
import { TranslatePanel } from './components/TranslatePanel';
import { StyleAndExportPanel } from './components/StyleAndExportPanel';
import { ModelsModal } from './components/ModelsModal';
import { BatchQueueModal } from './components/BatchQueueModal';
import { CoverMakerModal } from './components/CoverMakerModal';
import { TeleprompterModal } from './components/TeleprompterModal';
import { listAndLoadCustomFonts } from './utils/customFonts';

type StudioTab = 'cues' | 'translate' | 'style' | 'export';
type ProjectFilter = 'all' | 'video' | 'translated' | 'bilingual';

function uid(): string {
  return `zp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function base64ToFile(b64: string, name: string, mime: string): File {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

export default function App() {
  const { isEn, toggleLang, tr } = useI18n();
  const [projects, setProjects] = useState<SubtitleProject[]>([]);
  const [activeProject, setActiveProject] = useState<SubtitleProject | null>(null);
  const [mediaBlob, setMediaBlob] = useState<Blob | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);

  const [launcherMode, setLauncherMode] = useState<LauncherMode>('auto');
  const [sharedLinkUrl, setSharedLinkUrl] = useState('');
  const [canCancelBusy, setCanCancelBusy] = useState(false);
  const activeDownloadCancelRef = useRef<(() => void) | null>(null);
  const [projectFilter, setProjectFilter] = useState<ProjectFilter>('all');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [studioTab, setStudioTab] = useState<StudioTab>('cues');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('original');
  const [canvasFitMode, setCanvasFitMode] = useState<CanvasFitMode>('fit-blur');
  const [currentTime, setCurrentTime] = useState(0);
  const [selectedCueId, setSelectedCueId] = useState<number | null>(null);

  const [historyPast, setHistoryPast] = useState<SubtitleCue[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<SubtitleCue[][]>([]);

  const [busyStage, setBusyStage] = useState('');
  const [busyRatio, setBusyRatio] = useState(0);
  const [busyPartial, setBusyPartial] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [translatingCueId, setTranslatingCueId] = useState<number | null>(null);
  const [showModels, setShowModels] = useState(false);
  const [showBatch, setShowBatch] = useState(false);
  const [showCoverMaker, setShowCoverMaker] = useState(false);
  const [showTeleprompter, setShowTeleprompter] = useState(false);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [jumpCutEnabled, setJumpCutEnabled] = useState(false);
  const [jumpCutThresholdSec, setJumpCutThresholdSec] = useState(0.65);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('zirnegar-theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [mobileVideoPinned, setMobileVideoPinned] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('zirnegar-theme', theme);
  }, [theme]);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => {});
    listAndLoadCustomFonts().catch(() => {});
  }, []);

  useEffect(() => {
    if (!mediaBlob) {
      setMediaUrl(null);
      return;
    }
    const url = URL.createObjectURL(mediaBlob);
    setMediaUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaBlob]);

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (projectFilter === 'video') return p.isVideo;
      if (projectFilter === 'translated') return Boolean(p.translatedLang);
      if (projectFilter === 'bilingual') return Boolean(p.bilingualMode);
      return true;
    });
  }, [projects, projectFilter]);

  const counts = useMemo(
    () => ({
      all: projects.length,
      video: projects.filter((p) => p.isVideo).length,
      translated: projects.filter((p) => Boolean(p.translatedLang)).length,
      bilingual: projects.filter((p) => Boolean(p.bilingualMode)).length,
    }),
    [projects]
  );

  const persistProject = useCallback(async (proj: SubtitleProject) => {
    const updated = { ...proj, updatedAt: Date.now() };
    setActiveProject(updated);
    setProjects((prev) => {
      const others = prev.filter((p) => p.id !== updated.id);
      return [updated, ...others];
    });
    await saveProject(updated).catch(() => {});
  }, []);

  const openProjectInStudio = useCallback(async (proj: SubtitleProject, directBlob?: Blob | null) => {
    setActiveProject(proj);
    setSidebarOpen(false);
    setHistoryPast([]);
    setHistoryFuture([]);
    setCurrentTime(0);
    setSelectedCueId(proj.cues[0]?.id ?? null);
    setStudioTab('cues');
    setAspectRatio('original');
    setCanvasFitMode('fit-blur');
    setTrimStartSec(0);
    setTrimEndSec(0);
    setJumpCutEnabled(false);
    if (directBlob !== undefined) {
      setMediaBlob(directBlob);
    } else {
      const blob = await getProjectMedia(proj.id).catch(() => null);
      setMediaBlob(blob);
    }
  }, []);

  const handleStartAutoSubtitle = useCallback(
    async (spec: AutoSubtitleJobSpec) => {
      setErrorMsg('');
      setBusyStage('آماده‌سازی موتور هوش مصنوعی...');
      setBusyRatio(0.05);
      setBusyPartial('');
      const wake = await acquireWakeLock();

      try {
        const res = await tinyASREngine.transcribeFile(spec.file, spec.speechLang, {
          onStage: (msg) => setBusyStage(msg),
          onDownload: (p) => setDownloadProgress(p),
          onProgress: (ratio, partial) => {
            setBusyRatio(spec.autoTranslate ? ratio * 0.72 : ratio * 0.96);
            setBusyPartial(partial);
          },
        });
        setDownloadProgress(null);

        let cues = buildSubtitleCues(res.words, res.durationSec, spec.segmentPreset);
        if (getAutoApplyDictionary()) {
          cues = applyDictionaryToCues(cues).cues;
        }
        let originalCues: SubtitleCue[] | undefined;
        let translatedLang: string | undefined;
        let bilingualMode = false;

        const detectedSrc = normalizeTranslateLang(res.language || spec.speechLang);

        if (spec.autoTranslate && cues.length > 0 && detectedSrc !== spec.translateTarget) {
          setBusyStage('در حال ترجمه آفلاین زیرنویس با TinyTranslate...');
          originalCues = cues;
          cues = await tinyTranslateEngine.translateSubtitles(cues, detectedSrc, spec.translateTarget, {
            bilingual: spec.bilingual,
            onDownload: (p) => setDownloadProgress(p),
            onProgress: (done, total) => setBusyRatio(0.72 + (done / Math.max(1, total)) * 0.26),
          });
          setDownloadProgress(null);
          translatedLang = spec.translateTarget;
          bilingualMode = spec.bilingual;
        }

        const brandDefault = getDefaultBrandKitStyle();
        const now = Date.now();
        const project: SubtitleProject = {
          id: uid(),
          title: spec.file.name.replace(/\.[^.]+$/, ''),
          fileName: spec.file.name,
          mediaMime: spec.file.type || (isVideoFile(spec.file) ? 'video/mp4' : 'audio/mpeg'),
          isVideo: isVideoFile(spec.file),
          durationSec: res.durationSec,
          language: res.language,
          translatedLang,
          bilingualMode,
          cues,
          originalCues,
          words: res.words,
          style: brandDefault
            ? { ...DEFAULT_STYLE_CONFIG, ...brandDefault }
            : {
                ...DEFAULT_STYLE_CONFIG,
                ...(spec.segmentPreset === 'reels' ? { preset: 'reels', fontSizePct: 5.6, yPositionPct: 16 } : {}),
                ...(bilingualMode ? { preset: 'bilingual' } : {}),
              },
          createdAt: now,
          updatedAt: now,
        };

        await saveProject(project);
        await saveProjectMedia(project.id, spec.file).catch(() => {});
        setProjects((prev) => [project, ...prev]);
        await openProjectInStudio(project, spec.file);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در پردازش ویدیو');
      } finally {
        setDownloadProgress(null);
        await wake.release();
        setBusyStage('');
        setBusyRatio(0);
        setBusyPartial('');
      }
    },
    [openProjectInStudio]
  );

  const handleStartLinkDownload = useCallback(
    async (spec: LinkSubtitleJobSpec) => {
      setErrorMsg('');
      setActiveProject(null);
      setMediaBlob(null);
      setLauncherMode('link');
      setSharedLinkUrl(spec.url);
      setBusyStage(tr('آماده‌سازی موتور دانلود yt-dlp...', 'Preparing yt-dlp downloader engine...'));
      setBusyRatio(0.03);
      setBusyPartial('');
      setCanCancelBusy(true);

      const wake = await acquireWakeLock();
      try {
        const job = startNativeVideoDownload(spec.url, spec.quality, (p) => {
          const etaLabel =
            p.etaSec > 0
              ? ` (${Math.floor(p.etaSec / 60) > 0 ? `${Math.floor(p.etaSec / 60)}m ` : ''}${p.etaSec % 60}s)`
              : '';
          if (p.stage === 'init') {
            setBusyStage(tr('آماده‌سازی موتور yt-dlp و FFmpeg...', 'Initializing yt-dlp & FFmpeg...'));
            setBusyRatio(0.04);
          } else if (p.stage === 'fetching') {
            setBusyStage(tr('دریافت اطلاعات ویدیو از لینک...', 'Fetching video metadata...'));
            setBusyRatio(0.08);
          } else if (p.stage === 'merging') {
            setBusyStage(tr('ترکیب تصویر و صدا با FFmpeg...', 'Merging HD video & audio with FFmpeg...'));
            setBusyRatio(0.92);
          } else if (p.stage === 'loading') {
            setBusyStage(tr('بارگذاری ویدیو در استودیو...', 'Loading downloaded video...'));
            setBusyRatio(0.97);
          } else {
            const pct = p.percent >= 0 ? p.percent : 0;
            setBusyStage(
              tr(
                `در حال دانلود ویدیو... ${pct}%${etaLabel}`,
                `Downloading video... ${pct}%${etaLabel}`
              )
            );
            setBusyRatio(0.1 + (pct / 100) * 0.78);
          }
        });

        activeDownloadCancelRef.current = job.cancel;
        const downloaded = await job.promise;
        activeDownloadCancelRef.current = null;
        setCanCancelBusy(false);
        await wake.release();

        if (spec.saveRawToGallery) {
          await downloadBlobSmart(downloaded.file, downloaded.file.name).catch(() => {});
        }

        // Feed downloaded video straight into offline TinyASR + optional TinyTranslate studio pipeline
        await handleStartAutoSubtitle({
          file: downloaded.file,
          speechLang: spec.speechLang,
          segmentPreset: spec.segmentPreset,
          autoTranslate: spec.autoTranslate,
          translateTarget: spec.translateTarget,
          bilingual: spec.bilingual,
        });
      } catch (err) {
        activeDownloadCancelRef.current = null;
        setCanCancelBusy(false);
        await wake.release();
        setBusyStage('');
        setBusyRatio(0);
        setBusyPartial('');
        const msg = err instanceof Error ? err.message : String(err);
        if (msg !== 'CANCELLED') {
          setErrorMsg(
            tr(
              `خطا در دانلود لینک: ${msg} — اگر از ایران وصل هستید VPN را بررسی کنید یا موتور yt-dlp را آپدیت کنید.`,
              `Link download error: ${msg} — Check your connection/VPN or update the yt-dlp engine.`
            )
          );
        }
      }
    },
    [handleStartAutoSubtitle, tr]
  );

  const handleCancelBusy = useCallback(() => {
    activeDownloadCancelRef.current?.();
  }, []);

  const readSubtitleTextSmart = async (file: File): Promise<string> => {
    const buf = await file.arrayBuffer();
    const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    // Auto-detect legacy Persian Windows-1256 SRT files (no replacement chars & garbled bytes)
    const hasReplacement = utf8.includes('\uFFFD');
    const hasPersian = /[\u0600-\u06FF]/.test(utf8);
    if (hasReplacement || (!hasPersian && /[\xC0-\xFF]{3,}/.test(new TextDecoder('latin1').decode(buf)))) {
      try {
        const win1256 = new TextDecoder('windows-1256').decode(buf);
        if (/[\u0600-\u06FF]/.test(win1256)) return win1256;
      } catch {
        // fallback to utf8
      }
    }
    return utf8;
  };

  const handleImportSubtitleFile = useCallback(
    async (subFile: File, optionalMedia?: File) => {
      setErrorMsg('');
      try {
        const text = await readSubtitleTextSmart(subFile);
        const cues = parseSubtitleText(text);
        if (!cues.length) {
          setErrorMsg('هیچ خط زیرنویس معتبری داخل فایل پیدا نشد.');
          return;
        }
        const guessedLang = /[\u0600-\u06FF]/.test(cues.slice(0, 8).map((c) => c.text).join(' ')) ? 'fa' : 'en';
        const lastEnd = cues.reduce((m, c) => Math.max(m, c.end), 0);
        const now = Date.now();
        const project: SubtitleProject = {
          id: uid(),
          title: (optionalMedia?.name || subFile.name).replace(/\.[^.]+$/, ''),
          fileName: optionalMedia?.name || subFile.name,
          mediaMime: optionalMedia?.type,
          isVideo: optionalMedia ? isVideoFile(optionalMedia) : false,
          durationSec: lastEnd,
          language: guessedLang,
          cues,
          style: { ...DEFAULT_STYLE_CONFIG },
          createdAt: now,
          updatedAt: now,
        };
        await saveProject(project);
        if (optionalMedia) {
          await saveProjectMedia(project.id, optionalMedia).catch(() => {});
        }
        setProjects((prev) => [project, ...prev]);
        await openProjectInStudio(project, optionalMedia || null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در خواندن فایل زیرنویس');
      }
    },
    [openProjectInStudio]
  );

  const handleCreateManualVideoProject = useCallback(
    async (mediaFile: File) => {
      const now = Date.now();
      const project: SubtitleProject = {
        id: uid(),
        title: mediaFile.name.replace(/\.[^.]+$/, ''),
        fileName: mediaFile.name,
        mediaMime: mediaFile.type || 'video/mp4',
        isVideo: isVideoFile(mediaFile),
        durationSec: 0,
        language: 'fa',
        cues: [{ id: 1, start: 0.5, end: 3.0, text: 'زیرنویس اول را اینجا بنویسید...' }],
        style: { ...DEFAULT_STYLE_CONFIG },
        createdAt: now,
        updatedAt: now,
      };
      await saveProject(project);
      await saveProjectMedia(project.id, mediaFile).catch(() => {});
      setProjects((prev) => [project, ...prev]);
      await openProjectInStudio(project, mediaFile);
    },
    [openProjectInStudio]
  );

  useEffect(() => {
    const consumeNative = () => {
      const bridge = getAndroidBridge();
      const raw = bridge?.consumePendingShare?.();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as {
          files?: Array<{ name: string; mime: string; base64: string }>;
          sharedUrl?: string;
        };
        const files = (parsed.files || []).map((f) => base64ToFile(f.base64, f.name, f.mime));
        if (files.length > 0) {
          const sub = files.find((f) => isSubtitleFile(f));
          const media = files.find((f) => !isSubtitleFile(f));
          if (sub) {
            handleImportSubtitleFile(sub, media);
          } else if (media) {
            handleStartAutoSubtitle({
              file: media,
              speechLang: 'auto',
              segmentPreset: 'standard',
              autoTranslate: false,
              translateTarget: 'fa',
              bilingual: false,
            });
          }
          return;
        }
        if (parsed.sharedUrl && isAndroidDownloaderAvailable()) {
          const low = parsed.sharedUrl.toLowerCase();
          const isShortForm =
            low.includes('instagram.com/reel') ||
            low.includes('youtube.com/shorts') ||
            low.includes('tiktok.com');
          handleStartLinkDownload({
            url: parsed.sharedUrl,
            quality: '720p',
            speechLang: 'auto',
            segmentPreset: isShortForm ? 'reels' : 'standard',
            autoTranslate: false,
            translateTarget: 'fa',
            bilingual: false,
          });
        }
      } catch {
        // ignore
      }
    };

    consumeNative();
    window.addEventListener('zirnegar-native-share', consumeNative);

    if (new URLSearchParams(window.location.search).get('shared') === '1') {
      (async () => {
        try {
          const cache = await caches.open('zirnegar-share-v1');
          const metaRes = await cache.match('/__shared_meta');
          if (!metaRes) return;
          const meta = (await metaRes.json()) as Array<{ key: string; name: string; type: string }>;
          const files: File[] = [];
          for (const item of meta) {
            const res = await cache.match(item.key);
            if (res) {
              const b = await res.blob();
              files.push(new File([b], item.name, { type: item.type || b.type }));
            }
          }
          await caches.delete('zirnegar-share-v1');
          window.history.replaceState({}, '', '/');
          const sub = files.find((f) => isSubtitleFile(f));
          const media = files.find((f) => !isSubtitleFile(f));
          if (sub) handleImportSubtitleFile(sub, media);
          else if (media) {
            handleStartAutoSubtitle({
              file: media,
              speechLang: 'auto',
              segmentPreset: 'standard',
              autoTranslate: false,
              translateTarget: 'fa',
              bilingual: false,
            });
          }
        } catch {
          // ignore
        }
      })();
    }

    return () => window.removeEventListener('zirnegar-native-share', consumeNative);
  }, [handleImportSubtitleFile, handleStartAutoSubtitle, handleStartLinkDownload]);

  const handleChangeCues = useCallback(
    (nextCues: SubtitleCue[]) => {
      if (!activeProject) return;
      setHistoryPast((prev) => [...prev.slice(-39), activeProject.cues]);
      setHistoryFuture([]);
      persistProject({ ...activeProject, cues: nextCues });
    },
    [activeProject, persistProject]
  );

  const handleUndo = useCallback(() => {
    if (!activeProject || !historyPast.length) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryPast((h) => h.slice(0, -1));
    setHistoryFuture((f) => [activeProject.cues, ...f]);
    persistProject({ ...activeProject, cues: prev });
  }, [activeProject, historyPast, persistProject]);

  const handleRedo = useCallback(() => {
    if (!activeProject || !historyFuture.length) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((h) => [...h, activeProject.cues]);
    persistProject({ ...activeProject, cues: next });
  }, [activeProject, historyFuture, persistProject]);

  useEffect(() => {
    if (!activeProject) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !inInput) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !inInput) {
        e.preventDefault();
        handleRedo();
      } else if (e.code === 'Space' && !inInput && videoRef.current) {
        e.preventDefault();
        if (videoRef.current.paused) videoRef.current.play().catch(() => {});
        else videoRef.current.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeProject, handleRedo, handleUndo]);

  const handleTranslateSingleCue = async (cue: SubtitleCue) => {
    if (!activeProject) return;
    const src = normalizeTranslateLang(activeProject.language || 'en');
    const tgt = activeProject.translatedLang || (src === 'fa' ? 'en' : 'fa');
    if (src === tgt) return;
    setTranslatingCueId(cue.id);
    try {
      await tinyTranslateEngine.ensurePair(src, tgt, (p) => setDownloadProgress(p));
      const res = await tinyTranslateEngine.translateLine(cue.text, src, tgt, 0);
      const next = activeProject.cues.map((c) =>
        c.id === cue.id ? { ...c, text: res.text.trim() || c.text } : c
      );
      handleChangeCues(next);
    } catch {
      // ignore
    } finally {
      setDownloadProgress(null);
      setTranslatingCueId(null);
    }
  };

  const handleAttachVideo = async (file: File) => {
    if (!activeProject) return;
    setMediaBlob(file);
    await saveProjectMedia(activeProject.id, file).catch(() => {});
    await persistProject({
      ...activeProject,
      fileName: file.name,
      mediaMime: file.type,
      isVideo: isVideoFile(file),
    });
  };

  const goHome = () => {
    setActiveProject(null);
    setMediaBlob(null);
    setSidebarOpen(false);
  };

  return (
    <div className={`app-shell ${activeProject ? 'in-studio' : ''}`}>
      {/* Fixed Mobile Header (exact Avanegar layout & iOS safe-area) */}
      <header className="mobile-header">
        <div className="mobile-header-side">
          {activeProject ? (
            <button type="button" className="icon-btn" onClick={goHome} aria-label={tr('بازگشت', 'Back')}>
              <ArrowRight size={20} className="ltr-flip-icon" />
            </button>
          ) : (
            <button type="button" className="icon-btn" onClick={() => setSidebarOpen(true)} aria-label={tr('منو', 'Menu')}>
              <Menu size={20} />
            </button>
          )}
          <div className="mobile-brand">
            <span className="mobile-brand-dot">
              <Captions size={15} />
            </span>
            <strong>{activeProject ? activeProject.title : tr('زیرنگار', 'Zirnegar')}</strong>
          </div>
        </div>

        <div className="mobile-header-side">
          <button
            type="button"
            className="lang-toggle-pill"
            onClick={toggleLang}
            title={tr('تغییر زبان به انگلیسی', 'Switch language to Persian')}
          >
            {isEn ? 'فا' : 'EN'}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowModels(true)}
            title={tr('مدل‌های آفلاین', 'Offline Models')}
          >
            <HardDrive size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? tr('حالت روز', 'Light Mode') : tr('حالت شب', 'Dark Mode')}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {/* Sidebar Drawer Overlay on Mobile */}
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      {/* Right Sidebar (exact Avanegar 280px sidebar) */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-logo">
            <Captions size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 className="brand-title">{tr('زیرنگار', 'Zirnegar')}</h1>
            <p className="brand-sub">{tr('استودیو زیرنویس آفلاین', 'Offline AI Subtitle Studio')}</p>
          </div>
          <button
            type="button"
            className="icon-btn-xs mobile-only-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label={tr('بستن منو', 'Close Menu')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="engine-badge">
          <span className="status-dot ready" />
          <span>{tr('موتور زیرنویس و ترجمه آفلاین آماده', 'Offline AI Subtitles & Translate Ready')}</span>
        </div>

        <button
          type="button"
          className="btn btn-record"
          style={{ width: '100%' }}
          onClick={() => {
            goHome();
            setLauncherMode('auto');
          }}
        >
          <Plus size={16} />
          {tr('پروژه زیرنویس جدید', 'New Subtitle Project')}
        </button>

        <nav className="nav-section">
          <div className="nav-section-header">
            <span>{tr('آرشیو پروژه‌ها', 'Projects Archive')}</span>
          </div>
          <button
            type="button"
            className={`nav-item ${!activeProject && projectFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              goHome();
              setProjectFilter('all');
            }}
          >
            <span className="nav-item-main">
              <FolderOpen size={16} />
              <span className="nav-item-name">{tr('همه پروژه‌ها', 'All Projects')}</span>
            </span>
            <span className="nav-count">{counts.all}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${!activeProject && projectFilter === 'video' ? 'active' : ''}`}
            onClick={() => {
              goHome();
              setProjectFilter('video');
            }}
          >
            <span className="nav-item-main">
              <Film size={16} />
              <span className="nav-item-name">{tr('پروژه‌های ویدیویی', 'Video Projects')}</span>
            </span>
            <span className="nav-count">{counts.video}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${!activeProject && projectFilter === 'translated' ? 'active' : ''}`}
            onClick={() => {
              goHome();
              setProjectFilter('translated');
            }}
          >
            <span className="nav-item-main">
              <Languages size={16} />
              <span className="nav-item-name">{tr('ترجمه‌شده', 'Translated')}</span>
            </span>
            <span className="nav-count">{counts.translated}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${!activeProject && projectFilter === 'bilingual' ? 'active' : ''}`}
            onClick={() => {
              goHome();
              setProjectFilter('bilingual');
            }}
          >
            <span className="nav-item-main">
              <FileText size={16} />
              <span className="nav-item-name">{tr('دوزبانه', 'Bilingual')}</span>
            </span>
            <span className="nav-count">{counts.bilingual}</span>
          </button>
        </nav>

        {projects.length > 0 && (
          <nav className="nav-section">
            <div className="nav-section-header">
              <span>{tr('پروژه‌های اخیر', 'Recent Projects')}</span>
            </div>
            {projects.slice(0, 6).map((p) => (
              <button
                key={p.id}
                type="button"
                className={`nav-item ${activeProject?.id === p.id ? 'active' : ''}`}
                onClick={() => openProjectInStudio(p)}
              >
                <span className="nav-item-main">
                  <span className="cat-dot" style={{ background: p.translatedLang ? '#059669' : '#2563eb' }} />
                  <span className="nav-item-name">{p.title}</span>
                </span>
                <span className="nav-count">{p.cues.length}</span>
              </button>
            ))}
          </nav>
        )}

        <div className="sidebar-footer">
          <button
            type="button"
            className="nav-item"
            onClick={() => {
              setSidebarOpen(false);
              setShowBatch(true);
            }}
          >
            <span className="nav-item-main">
              <Layers size={16} />
              <span className="nav-item-name">{tr('پردازش دسته‌ای (Batch + ZIP)', 'Batch Queue (ZIP Export)')}</span>
            </span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => {
              setSidebarOpen(false);
              setShowModels(true);
            }}
          >
            <span className="nav-item-main">
              <HardDrive size={16} />
              <span className="nav-item-name">{tr('مدل‌ها و فضای حافظه', 'Offline Models & Storage')}</span>
            </span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={toggleLang}
          >
            <span className="nav-item-main">
              <Globe size={16} />
              <span className="nav-item-name">{isEn ? 'زبان فارسی (Persian)' : 'English Language'}</span>
            </span>
            <span className="nav-count">{isEn ? 'FA' : 'EN'}</span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            <span className="nav-item-main">
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              <span className="nav-item-name">
                {theme === 'dark' ? tr('حالت روز (روشن)', 'Light Mode') : tr('حالت شب (تیره)', 'Dark Mode')}
              </span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Area (exact Avanegar main-area) */}
      <main className="main-area">
        {downloadProgress && (
          <div className="progress-banner">
            <div className="progress-row">
              <span>
                {downloadProgress.phase === 'downloading'
                  ? tr('در حال دانلود آفلاین:', 'Downloading offline model:')
                  : tr('در حال بارگذاری در حافظه:', 'Loading into memory:')}{' '}
                <strong>{downloadProgress.modelName}</strong>
              </span>
              <span>
                {(downloadProgress.loaded / 1e6).toFixed(1)} / {(downloadProgress.total / 1e6).toFixed(1)} MB
              </span>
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

        {!activeProject ? (
          <LauncherView
            mode={launcherMode}
            onModeChange={setLauncherMode}
            projects={filteredProjects}
            busyStage={busyStage}
            busyRatio={busyRatio}
            busyPartial={busyPartial}
            errorMsg={errorMsg}
            canCancelBusy={canCancelBusy}
            onCancelBusy={handleCancelBusy}
            sharedLinkUrl={sharedLinkUrl}
            onStartAutoSubtitle={handleStartAutoSubtitle}
            onStartLinkDownload={handleStartLinkDownload}
            onImportSubtitleFile={handleImportSubtitleFile}
            onCreateManualVideoProject={handleCreateManualVideoProject}
            onOpenProject={(p) => openProjectInStudio(p)}
            onDuplicateProject={async (p) => {
              const now = Date.now();
              const copy: SubtitleProject = {
                ...p,
                id: uid(),
                title: `${p.title} (${tr('کپی', 'Copy')})`,
                cues: p.cues.map((c) => ({ ...c })),
                style: { ...p.style },
                createdAt: now,
                updatedAt: now,
              };
              await saveProject(copy);
              const existingMedia = await getProjectMedia(p.id).catch(() => null);
              if (existingMedia) {
                await saveProjectMedia(copy.id, existingMedia).catch(() => {});
              }
              setProjects((prev) => [copy, ...prev]);
            }}
            onDeleteProject={async (id) => {
              await deleteProject(id);
              setProjects((prev) => prev.filter((p) => p.id !== id));
            }}
            onExportBackup={async () => {
              const payload = JSON.stringify({ version: 1, exportedAt: Date.now(), projects }, null, 2);
              await downloadTextSmart(payload, `zirnegar-projects-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
            }}
            onImportBackup={async (file) => {
              try {
                const parsed = JSON.parse(await file.text());
                const incoming: SubtitleProject[] = Array.isArray(parsed)
                  ? parsed
                  : Array.isArray(parsed?.projects)
                    ? parsed.projects
                    : [];
                const valid = incoming.filter((item) => item && item.title && Array.isArray(item.cues));
                if (!valid.length) {
                  setErrorMsg(tr('هیچ پروژه معتبری در فایل بکاپ پیدا نشد.', 'No valid projects found in backup file.'));
                  return;
                }
                for (const proj of valid) {
                  const fresh: SubtitleProject = {
                    ...proj,
                    id: projects.some((ex) => ex.id === proj.id) ? uid() : proj.id || uid(),
                    style: { ...DEFAULT_STYLE_CONFIG, ...(proj.style || {}) },
                    updatedAt: Date.now(),
                  };
                  await saveProject(fresh);
                }
                setProjects(await listProjects());
              } catch {
                setErrorMsg(tr('فایل بکاپ JSON معتبر نیست.', 'Invalid project backup JSON file.'));
              }
            }}
            onOpenModels={() => setShowModels(true)}
            onOpenTeleprompter={() => setShowTeleprompter(true)}
          />
        ) : (
          <div className="active-studio-wrap">
            {/* Project Top Header Card */}
            <div className="studio-project-bar">
              <button
                type="button"
                className="icon-btn studio-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label={tr('منو', 'Menu')}
                title={tr('باز کردن منوی کناری', 'Open Sidebar Menu')}
              >
                <Menu size={18} />
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={goHome}>
                <ArrowRight size={15} className="ltr-flip-icon" />
                {tr('پروژه‌ها', 'Projects')}
              </button>
              <input
                className="studio-project-title"
                value={activeProject.title}
                onChange={(e) => persistProject({ ...activeProject, title: e.target.value })}
                aria-label={tr('نام پروژه', 'Project Title')}
              />
              <span className="cue-count-pill">
                {activeProject.cues.length} {tr('خط زیرنویس', 'cues')}
              </span>
            </div>

            <div className="studio-workspace">
              <div className={`studio-stage-col ${mobileVideoPinned ? 'mobile-pinned' : ''}`}>
                <VideoStage
                  projectId={activeProject.id}
                  projectTitle={activeProject.title}
                  mediaBlob={mediaBlob}
                  mediaUrl={mediaUrl}
                  isVideo={activeProject.isVideo}
                  cues={activeProject.cues}
                  style={activeProject.style}
                  aspectPreview={aspectRatio}
                  canvasFitMode={canvasFitMode}
                  trimStartSec={trimStartSec}
                  trimEndSec={trimEndSec}
                  jumpCutEnabled={jumpCutEnabled}
                  jumpCutThresholdSec={jumpCutThresholdSec}
                  currentTime={currentTime}
                  duration={activeProject.durationSec}
                  selectedCueId={selectedCueId}
                  onTimeUpdate={setCurrentTime}
                  onDurationChange={(d) => {
                    if (Math.abs(d - activeProject.durationSec) > 0.3) {
                      persistProject({ ...activeProject, durationSec: d });
                    }
                  }}
                  onSelectCue={setSelectedCueId}
                  onUpdateCueTiming={(cueId, start, end) => {
                    const next = activeProject.cues.map((c) => (c.id === cueId ? { ...c, start, end } : c));
                    persistProject({ ...activeProject, cues: next });
                  }}
                  onAttachVideo={handleAttachVideo}
                  onChangeDisplayMode={(displayMode) => {
                    persistProject({
                      ...activeProject,
                      style: {
                        ...activeProject.style,
                        displayMode,
                        karaokeHighlight: displayMode === 'karaoke',
                      },
                    });
                  }}
                  onDragSubtitlePosition={(yPositionPct, xOffsetPct) => {
                    persistProject({
                      ...activeProject,
                      style: {
                        ...activeProject.style,
                        yPositionPct,
                        xOffsetPct,
                      },
                    });
                  }}
                  mobilePinned={mobileVideoPinned}
                  onToggleMobilePin={() => setMobileVideoPinned((v) => !v)}
                  videoRef={videoRef}
                />
              </div>

              <div className="studio-inspector-col">
                <div className="mode-switch mode-switch-4">
                  <button
                    type="button"
                    className={`mode-btn ${studioTab === 'cues' ? 'active' : ''}`}
                    onClick={() => setStudioTab('cues')}
                  >
                    <ListVideo size={15} />
                    {tr('خطوط', 'Cues')}
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${studioTab === 'translate' ? 'active' : ''}`}
                    onClick={() => setStudioTab('translate')}
                  >
                    <Languages size={15} />
                    {tr('ترجمه', 'Translate')}
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${studioTab === 'style' ? 'active' : ''}`}
                    onClick={() => setStudioTab('style')}
                  >
                    <Palette size={15} />
                    {tr('استایل', 'Style')}
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${studioTab === 'export' ? 'active' : ''}`}
                    onClick={() => setStudioTab('export')}
                  >
                    <Download size={15} />
                    {tr('خروجی', 'Export')}
                  </button>
                </div>

                {studioTab === 'cues' && (
                  <CueEditorPanel
                    cues={activeProject.cues}
                    style={activeProject.style}
                    words={activeProject.words}
                    durationSec={activeProject.durationSec}
                    currentTime={currentTime}
                    selectedCueId={selectedCueId}
                    canUndo={historyPast.length > 0}
                    canRedo={historyFuture.length > 0}
                    translatingCueId={translatingCueId}
                    onChangeCues={handleChangeCues}
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                    onSelectCue={setSelectedCueId}
                    onSeek={(sec) => {
                      if (videoRef.current) videoRef.current.currentTime = sec;
                      setCurrentTime(sec);
                    }}
                    onTranslateSingleCue={handleTranslateSingleCue}
                  />
                )}

                {studioTab === 'translate' && (
                  <TranslatePanel
                    project={activeProject}
                    onApplyTranslation={({ cues, originalCues, translatedLang, bilingualMode }) => {
                      setHistoryPast((prev) => [...prev.slice(-39), activeProject.cues]);
                      setHistoryFuture([]);
                      persistProject({
                        ...activeProject,
                        cues,
                        originalCues,
                        translatedLang,
                        bilingualMode,
                      });
                    }}
                    onRestoreOriginal={() => {
                      if (!activeProject.originalCues) return;
                      setHistoryPast((prev) => [...prev.slice(-39), activeProject.cues]);
                      persistProject({
                        ...activeProject,
                        cues: activeProject.originalCues,
                        translatedLang: undefined,
                        bilingualMode: false,
                      });
                    }}
                    onSwapBilingualLines={() => {
                      const nextOrder =
                        activeProject.style.bilingualOrder === 'translated-top' ? 'original-top' : 'translated-top';
                      persistProject({
                        ...activeProject,
                        style: { ...activeProject.style, bilingualOrder: nextOrder },
                      });
                    }}
                    onDownloadProgress={setDownloadProgress}
                  />
                )}

                {(studioTab === 'style' || studioTab === 'export') && (
                  <StyleAndExportPanel
                    mode={studioTab}
                    project={activeProject}
                    mediaBlob={mediaBlob}
                    currentTime={currentTime}
                    selectedCueId={selectedCueId}
                    aspectRatio={aspectRatio}
                    canvasFitMode={canvasFitMode}
                    trimStartSec={trimStartSec}
                    trimEndSec={trimEndSec}
                    jumpCutEnabled={jumpCutEnabled}
                    jumpCutThresholdSec={jumpCutThresholdSec}
                    onJumpCutChange={(en, thr) => {
                      setJumpCutEnabled(en);
                      setJumpCutThresholdSec(thr);
                    }}
                    onOpenCoverMaker={() => setShowCoverMaker(true)}
                    onTrimChange={(s, e) => {
                      setTrimStartSec(s);
                      setTrimEndSec(e);
                    }}
                    onAspectRatioChange={setAspectRatio}
                    onCanvasFitModeChange={setCanvasFitMode}
                    onUpdateStyle={(patch: Partial<SubtitleStyleConfig>) => {
                      persistProject({
                        ...activeProject,
                        style: { ...activeProject.style, ...patch },
                      });
                    }}
                    onTranslatedForBurn={(cues, originalCues, tgtLang, bilingual) => {
                      persistProject({
                        ...activeProject,
                        cues,
                        originalCues,
                        translatedLang: tgtLang,
                        bilingualMode: bilingual,
                      });
                    }}
                    onDownloadProgress={setDownloadProgress}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (exact Avanegar bottom-nav) */}
      <nav className="bottom-nav">
        {!activeProject ? (
          <>
            <button
              type="button"
              className={`bottom-nav-btn ${launcherMode === 'auto' ? 'active' : ''}`}
              onClick={() => {
                setLauncherMode('auto');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <Captions size={19} />
              <span>{tr('زیرنویس جدید', 'New Sub')}</span>
            </button>
            <button
              type="button"
              className={`bottom-nav-btn ${launcherMode === 'import' ? 'active' : ''}`}
              onClick={() => {
                setLauncherMode('import');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <FileText size={19} />
              <span>{tr('ورود SRT', 'Import SRT')}</span>
            </button>
            <button
              type="button"
              className="bottom-nav-btn"
              onClick={() => {
                const el = document.getElementById('projects-archive');
                el?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <FolderOpen size={19} />
              <span>{tr('پروژه‌ها', 'Projects')}</span>
              {projects.length > 0 && <span className="bottom-nav-badge">{projects.length}</span>}
            </button>
            <button
              type="button"
              className="bottom-nav-btn"
              onClick={() => setShowModels(true)}
            >
              <HardDrive size={19} />
              <span>{tr('مدل‌ها', 'Models')}</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`bottom-nav-btn ${studioTab === 'cues' ? 'active' : ''}`}
              onClick={() => setStudioTab('cues')}
            >
              <ListVideo size={19} />
              <span>{tr('خطوط', 'Cues')}</span>
            </button>
            <button
              type="button"
              className={`bottom-nav-btn ${studioTab === 'translate' ? 'active' : ''}`}
              onClick={() => setStudioTab('translate')}
            >
              <Languages size={19} />
              <span>{tr('ترجمه', 'Translate')}</span>
            </button>
            <button
              type="button"
              className={`bottom-nav-btn ${studioTab === 'style' ? 'active' : ''}`}
              onClick={() => setStudioTab('style')}
            >
              <Palette size={19} />
              <span>{tr('استایل', 'Style')}</span>
            </button>
            <button
              type="button"
              className={`bottom-nav-btn ${studioTab === 'export' ? 'active' : ''}`}
              onClick={() => setStudioTab('export')}
            >
              <Download size={19} />
              <span>{tr('خروجی', 'Export')}</span>
            </button>
          </>
        )}
      </nav>

      {showModels && (
        <ModelsModal
          downloadProgress={downloadProgress}
          projectCount={projects.length}
          onClose={() => setShowModels(false)}
          onDownloadProgress={setDownloadProgress}
        />
      )}

      {showBatch && (
        <BatchQueueModal
          onClose={() => setShowBatch(false)}
          onDownloadProgress={setDownloadProgress}
        />
      )}

      {showCoverMaker && activeProject && (
        <CoverMakerModal
          projectTitle={activeProject.title}
          videoEl={activeProject.isVideo ? videoRef.current : null}
          style={activeProject.style}
          defaultHook={activeProject.style.topLabelText || activeProject.cues[0]?.text}
          onClose={() => setShowCoverMaker(false)}
        />
      )}

      {showTeleprompter && (
        <TeleprompterModal
          onClose={() => setShowTeleprompter(false)}
          onRecordedFile={(file) => {
            setShowTeleprompter(false);
            handleStartAutoSubtitle({
              file,
              speechLang: 'auto',
              segmentPreset: 'reels',
              autoTranslate: false,
              translateTarget: 'fa',
              bilingual: false,
            });
          }}
        />
      )}
    </div>
  );
}
