import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Captions,
  Download,
  HardDrive,
  Languages,
  ListVideo,
  Moon,
  Palette,
  Plus,
  Sun,
} from 'lucide-react';
import {
  type AspectRatioMode,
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
import { getAndroidBridge } from './utils/fileDownload';
import { acquireWakeLock } from './utils/wakeLock';
import { LauncherView, type AutoSubtitleJobSpec } from './components/LauncherView';
import { VideoStage } from './components/VideoStage';
import { CueEditorPanel } from './components/CueEditorPanel';
import { TranslatePanel } from './components/TranslatePanel';
import { StyleAndExportPanel } from './components/StyleAndExportPanel';
import { ModelsModal } from './components/ModelsModal';

type StudioTab = 'cues' | 'translate' | 'style' | 'export';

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
  const [projects, setProjects] = useState<SubtitleProject[]>([]);
  const [activeProject, setActiveProject] = useState<SubtitleProject | null>(null);
  const [mediaBlob, setMediaBlob] = useState<Blob | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);

  const [studioTab, setStudioTab] = useState<StudioTab>('cues');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('original');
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

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('zirnegar-theme') as 'dark' | 'light') || 'dark';
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('zirnegar-theme', theme);
  }, [theme]);

  // Load saved projects from IndexedDB on boot
  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => {});
  }, []);

  // Manage Object URL lifecycle for active media blob
  useEffect(() => {
    if (!mediaBlob) {
      setMediaUrl(null);
      return;
    }
    const url = URL.createObjectURL(mediaBlob);
    setMediaUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaBlob]);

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
    setHistoryPast([]);
    setHistoryFuture([]);
    setCurrentTime(0);
    setSelectedCueId(proj.cues[0]?.id ?? null);
    setStudioTab('cues');
    setAspectRatio('original');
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
          style: {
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

  const handleImportSubtitleFile = useCallback(
    async (subFile: File, optionalMedia?: File) => {
      setErrorMsg('');
      try {
        const text = await subFile.text();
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

  // Consume Native Android Share Intent & PWA Web Share Target
  useEffect(() => {
    const consumeNative = () => {
      const bridge = getAndroidBridge();
      const raw = bridge?.consumePendingShare?.();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as { files?: Array<{ name: string; mime: string; base64: string }> };
        const files = (parsed.files || []).map((f) => base64ToFile(f.base64, f.name, f.mime));
        if (!files.length) return;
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
  }, [handleImportSubtitleFile, handleStartAutoSubtitle]);

  // Cues mutation with Undo/Redo stack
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

  // Global keyboard shortcuts inside Studio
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

  return (
    <div className="app-shell">
      {/* Sticky Safe-Area Header */}
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-side">
            {activeProject && (
              <button
                type="button"
                className="icon-btn"
                title="بازگشت به لیست پروژه‌ها"
                onClick={() => {
                  setActiveProject(null);
                  setMediaBlob(null);
                }}
              >
                <ArrowRight size={18} />
              </button>
            )}
            <div className="brand-logo">
              <Captions size={20} />
            </div>
            <div className="brand-text">
              <strong>زیرنگار</strong>
              {activeProject ? (
                <input
                  className="project-title-input"
                  value={activeProject.title}
                  onChange={(e) => persistProject({ ...activeProject, title: e.target.value })}
                  aria-label="نام پروژه"
                />
              ) : (
                <span>استودیو حرفه‌ای زیرنویس آفلاین</span>
              )}
            </div>
          </div>

          <div className="top-actions">
            {activeProject && (
              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  setActiveProject(null);
                  setMediaBlob(null);
                }}
              >
                <Plus size={14} />
                پروژه جدید
              </button>
            )}
            <button
              type="button"
              className="pill-btn"
              onClick={() => setShowModels(true)}
              title="مدیریت مدل‌های آفلاین"
            >
              <HardDrive size={14} />
              مدل‌ها
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'حالت روشن' : 'حالت تاریک'}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>

      {/* Global Model Download Progress Pill */}
      {downloadProgress && (
        <div className="download-banner">
          <div className="download-banner-top">
            <span>
              {downloadProgress.phase === 'downloading' ? 'در حال دانلود آفلاین:' : 'در حال بارگذاری در حافظه:'}{' '}
              <strong>{downloadProgress.modelName}</strong>
            </span>
            <span>
              {(downloadProgress.loaded / 1e6).toFixed(1)} / {(downloadProgress.total / 1e6).toFixed(1)} MB
            </span>
          </div>
          <div className="progress-bar">
            <div
              style={{
                width: `${Math.min(100, Math.round((downloadProgress.loaded / Math.max(1, downloadProgress.total)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      {!activeProject ? (
        <LauncherView
          projects={projects}
          busyStage={busyStage}
          busyRatio={busyRatio}
          busyPartial={busyPartial}
          errorMsg={errorMsg}
          onStartAutoSubtitle={handleStartAutoSubtitle}
          onImportSubtitleFile={handleImportSubtitleFile}
          onCreateManualVideoProject={handleCreateManualVideoProject}
          onOpenProject={(p) => openProjectInStudio(p)}
          onDeleteProject={async (id) => {
            await deleteProject(id);
            setProjects((prev) => prev.filter((p) => p.id !== id));
          }}
        />
      ) : (
        <main className="studio-workspace">
          <div className="studio-stage-col">
            <VideoStage
              mediaUrl={mediaUrl}
              isVideo={activeProject.isVideo}
              cues={activeProject.cues}
              style={activeProject.style}
              aspectPreview={aspectRatio}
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
              onAttachVideo={handleAttachVideo}
              videoRef={videoRef}
            />
          </div>

          <aside className="studio-inspector-col">
            <nav className="studio-tabs">
              <button
                type="button"
                className={studioTab === 'cues' ? 'active' : ''}
                onClick={() => setStudioTab('cues')}
              >
                <ListVideo size={15} />
                خطوط ({activeProject.cues.length})
              </button>
              <button
                type="button"
                className={studioTab === 'translate' ? 'active' : ''}
                onClick={() => setStudioTab('translate')}
              >
                <Languages size={15} />
                ترجمه
              </button>
              <button
                type="button"
                className={studioTab === 'style' ? 'active' : ''}
                onClick={() => setStudioTab('style')}
              >
                <Palette size={15} />
                استایل
              </button>
              <button
                type="button"
                className={studioTab === 'export' ? 'active' : ''}
                onClick={() => setStudioTab('export')}
              >
                <Download size={15} />
                خروجی
              </button>
            </nav>

            {studioTab === 'cues' && (
              <CueEditorPanel
                cues={activeProject.cues}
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
                aspectRatio={aspectRatio}
                onAspectRatioChange={setAspectRatio}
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
          </aside>
        </main>
      )}

      {showModels && (
        <ModelsModal
          onClose={() => setShowModels(false)}
          onDownloadProgress={setDownloadProgress}
        />
      )}
    </div>
  );
}
