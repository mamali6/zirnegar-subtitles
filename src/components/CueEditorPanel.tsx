import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpToLine,
  BookA,
  CheckSquare,
  Clock,
  Combine,
  CornerDownLeft,
  Eraser,
  Eye,
  EyeOff,
  ImageDown,
  Languages,
  MoreHorizontal,
  Plus,
  Redo2,
  Replace,
  Scissors,
  Search,
  Smile,
  Sparkles,
  Square,
  Star,
  Trash2,
  Undo2,
  UserRound,
  Wand2,
} from 'lucide-react';
import { SPEAKER_COLORS, type SubtitleCue, type SubtitleStyleConfig, type TranscriptWord } from '../types';
import { autoAddEmojisToCues, clearAllEmojisFromCues, QUICK_EMOJIS } from '../utils/autoEmoji';
import {
  addDictionaryRule,
  applyDictionaryToCues,
  deleteDictionaryRule,
  type DictionaryRule,
  getAutoApplyDictionary,
  loadDictionaryRules,
  setAutoApplyDictionary,
  toggleDictionaryRule,
} from '../utils/customDictionary';
import { renderCueToTransparentPng } from '../subtitles/hardsub';
import { downloadBlobSmart } from '../utils/fileDownload';
import {
  analyzeCueQuality,
  autoFixCueReadability,
  buildSubtitleCues,
  type CueSegmentPreset,
  findAndReplaceCues,
  fixOverlapsAndGaps,
  formatSrtTime,
  insertCueAt,
  mergeCueWithNext,
  mergeSelectedCues,
  parseTimecode,
  shiftCues,
  shiftSelectedCues,
  splitCue,
  stretchCues,
  stripSubtitlePunctuation,
} from '../subtitles/formats';
import { virastarPersian } from '../utils/persianVirastar';
import { useI18n } from '../i18n';

interface CueEditorPanelProps {
  cues: SubtitleCue[];
  style?: SubtitleStyleConfig;
  words?: TranscriptWord[];
  durationSec: number;
  currentTime: number;
  selectedCueId: number | null;
  canUndo: boolean;
  canRedo: boolean;
  translatingCueId: number | null;
  onChangeCues: (next: SubtitleCue[], label?: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectCue: (id: number) => void;
  onSeek: (sec: number) => void;
  onTranslateSingleCue: (cue: SubtitleCue) => void;
}

export const CueEditorPanel: React.FC<CueEditorPanelProps> = ({
  cues,
  style,
  words,
  durationSec,
  currentTime,
  selectedCueId,
  canUndo,
  canRedo,
  translatingCueId,
  onChangeCues,
  onUndo,
  onRedo,
  onSelectCue,
  onSeek,
  onTranslateSingleCue,
}) => {
  const { tr } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showTimingTools, setShowTimingTools] = useState(false);
  const [customShiftMs, setCustomShiftMs] = useState('500');
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [segPreset, setSegPreset] = useState<CueSegmentPreset>('standard');
  const [statusNotice, setStatusNotice] = useState('');
  const [groupMode, setGroupMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [emojiPickerCueId, setEmojiPickerCueId] = useState<number | null>(null);
  const [starPickerCueId, setStarPickerCueId] = useState<number | null>(null);
  const [expandedCueId, setExpandedCueId] = useState<number | null>(null);
  const [showDict, setShowDict] = useState(false);
  const [dictRules, setDictRules] = useState<DictionaryRule[]>(() => loadDictionaryRules());
  const [dictAutoApply, setDictAutoApply] = useState<boolean>(() => getAutoApplyDictionary());
  const [newDictFrom, setNewDictFrom] = useState('');
  const [newDictTo, setNewDictTo] = useState('');

  const toggleSelectId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(''), 2800);
  };

  const qcReports = useMemo(() => {
    return cues.map((c, i) => analyzeCueQuality(c, cues[i + 1]));
  }, [cues]);

  const warningCount = useMemo(
    () => qcReports.filter((r) => r.issues.length > 0).length,
    [qcReports]
  );

  const cutCueCount = useMemo(() => cues.filter((c) => c.cutFromVideo).length, [cues]);

  const visibleCues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cues
      .map((cue, index) => ({ cue, index, qc: qcReports[index] }))
      .filter(({ cue, qc }) => {
        if (onlyWarnings && qc.issues.length === 0) return false;
        if (!q) return true;
        return (
          cue.text.toLowerCase().includes(q) ||
          (cue.secondaryText && cue.secondaryText.toLowerCase().includes(q)) ||
          String(cue.id) === q
        );
      });
  }, [cues, onlyWarnings, qcReports, searchQuery]);

  const updateCueField = (index: number, patch: Partial<SubtitleCue>) => {
    const next = cues.map((c, i) => (i === index ? { ...c, ...patch } : c));
    onChangeCues(next);
  };

  const handleTimeEdit = (index: number, field: 'start' | 'end', raw: string) => {
    const parsed = parseTimecode(raw);
    if (parsed === null) return;
    const cur = cues[index];
    if (field === 'start') {
      updateCueField(index, { start: Math.max(0, parsed), end: Math.max(parsed + 0.2, cur.end) });
    } else {
      updateCueField(index, { end: Math.max(cur.start + 0.2, parsed) });
    }
  };

  const handleResegment = (preset: CueSegmentPreset) => {
    if (!words || !words.length) return;
    setSegPreset(preset);
    const rebuilt = buildSubtitleCues(words, durationSec, preset);
    onChangeCues(rebuilt, 'بازچینی خطوط');
    flashNotice(
      preset === 'reels'
        ? 'زیرنویس برای ریلز/شورتس کوتاه و سریع چیده شد.'
        : preset === 'short'
          ? 'زیرنویس به حالت خطوط کوتاه تبدیل شد.'
          : 'زیرنویس به حالت استاندارد سینمایی بازچینی شد.'
    );
  };

  const handleRunReplace = () => {
    if (!findText) return;
    const res = findAndReplaceCues(cues, findText, replaceText, false);
    if (res.count === 0) {
      flashNotice('موردی برای جایگزینی پیدا نشد.');
      return;
    }
    onChangeCues(res.cues, 'جایگزینی سراسری');
    flashNotice(`${res.count} مورد جایگزین شد.`);
  };

  const handleVirastar = () => {
    const next = cues.map((c) => ({
      ...c,
      text: /[\u0600-\u06FF]/.test(c.text) ? virastarPersian(c.text) : c.text,
      secondaryText:
        c.secondaryText && /[\u0600-\u06FF]/.test(c.secondaryText)
          ? virastarPersian(c.secondaryText)
          : c.secondaryText,
    }));
    onChangeCues(next, 'ویراستار فارسی');
    flashNotice('نیم‌فاصله و نگارش فارسی تمام خطوط اصلاح شد.');
  };

  const handleFixOverlaps = () => {
    const fixed = fixOverlapsAndGaps(cues, durationSec);
    onChangeCues(fixed, 'رفع هم‌پوشانی');
    flashNotice('هم‌پوشانی‌ها، زمان‌های خیلی کوتاه و فاصله‌های چشمک‌زن اصلاح شدند.');
  };

  const handleAutoBalanceReadability = () => {
    const { cues: balanced, fixedCount } = autoFixCueReadability(cues, durationSec);
    if (fixedCount === 0) {
      flashNotice(tr('خوانایی و تعادل خطوط زیرنویس در وضعیت عالی است!', 'All subtitle lines are already balanced!'));
      return;
    }
    onChangeCues(balanced, 'تعادل خوانایی CPS');
    flashNotice(
      tr(
        `${fixedCount} خط طولانی یا خیلی سریع به استاندارد خوانایی (۲ خط متعادل / CPS استاندارد) اصلاح شد!`,
        `Auto-balanced ${fixedCount} cues for crisp readability & standard CPS!`
      )
    );
  };

  const handleStripPunctuation = () => {
    const cleaned = stripSubtitlePunctuation(cues);
    onChangeCues(cleaned, 'حذف علائم نگارشی');
    flashNotice(tr('علائم نگارشی اضافه (. ، ؟ ! « ») از تمام زیرنویس‌ها حذف شد.', 'Removed extra punctuation from all cues.'));
  };

  const handleAutoEmoji = () => {
    const hasAny = cues.some((c) => c.emoji);
    if (hasAny) {
      onChangeCues(clearAllEmojisFromCues(cues), 'حذف ایموجی‌ها');
      flashNotice(tr('ایموجی‌های خودکار پاک شدند.', 'Cleared all cue emojis.'));
      return;
    }
    const { cues: next, addedCount } = autoAddEmojisToCues(cues);
    onChangeCues(next, 'ایموجی خودکار');
    flashNotice(tr(`${addedCount} ایموجی هوشمند متناسب با متن اضافه شد!`, `Added ${addedCount} smart emojis!`));
  };

  const handleToggleLineBreak = (index: number) => {
    const cur = cues[index];
    if (cur.text.includes('\n')) {
      updateCueField(index, { text: cur.text.replace(/\s*\n+\s*/g, ' ') });
    } else {
      const wordsArr = cur.text.trim().split(/\s+/);
      if (wordsArr.length < 2) return;
      const mid = Math.ceil(wordsArr.length / 2);
      updateCueField(index, { text: `${wordsArr.slice(0, mid).join(' ')}\n${wordsArr.slice(mid).join(' ')}` });
    }
  };

  const handleExportCueSticker = async (cue: SubtitleCue) => {
    if (!style) return;
    try {
      const blob = await renderCueToTransparentPng(cue, style);
      await downloadBlobSmart(blob, `zirnegar-sticker-${cue.id}.png`);
      flashNotice(tr('استیکر PNG شفاف آماده و دانلود شد! (مناسب استوری و Canva)', 'Transparent PNG sticker downloaded!'));
    } catch {
      flashNotice(tr('خطا در ساخت تصویر PNG', 'PNG export failed'));
    }
  };

  const handleGroupDelete = () => {
    if (!selectedIds.size) return;
    const next = cues.filter((c) => !selectedIds.has(c.id)).map((c, i) => ({ ...c, id: i + 1 }));
    onChangeCues(next, 'حذف گروهی');
    flashNotice(`${selectedIds.size} خط زیرنویس حذف شد.`);
    setSelectedIds(new Set());
  };

  const handleGroupMerge = () => {
    if (selectedIds.size < 2) {
      flashNotice('برای ادغام گروهی حداقل ۲ خط انتخاب کنید.');
      return;
    }
    const next = mergeSelectedCues(cues, selectedIds);
    onChangeCues(next, 'ادغام گروهی');
    flashNotice(`${selectedIds.size} خط انتخاب‌شده با هم ادغام شدند.`);
    setSelectedIds(new Set());
  };

  const handleGroupShift = (deltaSec: number) => {
    if (!selectedIds.size) return;
    const next = shiftSelectedCues(cues, selectedIds, deltaSec);
    onChangeCues(next, 'شیفت گروهی');
    flashNotice(`${selectedIds.size} خط به اندازه ${deltaSec > 0 ? '+' : ''}${deltaSec} ثانیه جابه‌جا شد.`);
  };

  const handleGroupSpeaker = (spk: '1' | '2' | '3') => {
    if (!selectedIds.size) return;
    const next = cues.map((c) => (selectedIds.has(c.id) ? { ...c, speaker: spk === '1' ? undefined : spk } : c));
    onChangeCues(next, 'تغییر گوینده گروهی');
    flashNotice(`گوینده ${selectedIds.size} خط به «${SPEAKER_COLORS[spk].label}» تغییر کرد.`);
  };

  const activeCueId = cues.find((c) => currentTime >= c.start - 0.04 && currentTime <= c.end + 0.06)?.id ?? null;

  return (
    <div className="panel-body">
      {/* Top Toolbar */}
      <div className="editor-toolbar">
        <div className="toolbar-row">
          <div className="search-input-wrap">
            <Search size={14} />
            <input
              type="text"
              placeholder={tr('جستجو در زیرنویس...', 'Search subtitles...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <button type="button" className="icon-btn" onClick={onUndo} disabled={!canUndo} title={tr('بازگشت (Undo)', 'Undo')}>
            <Undo2 size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={onRedo} disabled={!canRedo} title={tr('تکرار (Redo)', 'Redo')}>
            <Redo2 size={15} />
          </button>
          <button
            type="button"
            className={`pill-btn ${showReplace ? 'active' : ''}`}
            onClick={() => setShowReplace((v) => !v)}
            title={tr('جستجو و جایگزینی سراسری', 'Find & Replace All')}
          >
            <Replace size={13} />
            {tr('جایگزینی', 'Replace')}
          </button>
          <button
            type="button"
            className={`pill-btn ${showDict ? 'active' : ''}`}
            onClick={() => setShowDict((v) => !v)}
            title={tr('واژه‌نامه اختصاصی و اصلاح خودکار دائمی', 'Custom Auto-Correct Dictionary')}
          >
            <BookA size={13} />
            {tr('واژه‌نامه', 'Dictionary')}
          </button>
          <button
            type="button"
            className={`pill-btn ${showTimingTools ? 'active' : ''}`}
            onClick={() => setShowTimingTools((v) => !v)}
            title={tr('همگام‌سازی و شیفت زمان', 'Sync & Time Shift')}
          >
            <Clock size={13} />
            {tr('زمان‌بندی', 'Timing')}
          </button>
        </div>

        <div className="toolbar-row wrap">
          <button
            type="button"
            className="pill-btn primary-soft"
            onClick={() => {
              const next = insertCueAt(cues, currentTime);
              onChangeCues(next, 'افزودن خط');
              flashNotice(tr(`خط جدید در ${formatSrtTime(currentTime)} اضافه شد.`, `Added cue at ${formatSrtTime(currentTime)}`));
            }}
          >
            <Plus size={13} />
            {tr('خط جدید در الان', 'Add Cue Here')}
          </button>

          <button type="button" className="pill-btn" onClick={handleFixOverlaps}>
            <Wand2 size={13} />
            {tr('رفع هم‌پوشانی', 'Fix Overlaps')}
          </button>

          <button
            type="button"
            className="pill-btn"
            onClick={handleAutoBalanceReadability}
            title={tr('تقسیم خودکار جملات طولانی به ۲ خط متعادل و اصلاح سرعت خوانایی (CPS)', 'Auto-split long lines and balance CPS readability')}
          >
            <Sparkles size={13} />
            {tr('تعادل خودکار (CPS)', 'Auto CPS Balance')}
          </button>

          <button type="button" className="pill-btn" onClick={handleVirastar}>
            <Sparkles size={13} />
            {tr('ویراستار فارسی', 'Persian Polish')}
          </button>

          <button
            type="button"
            className="pill-btn"
            onClick={handleStripPunctuation}
            title={tr('حذف ویرگول، نقطه و علائم نگارشی برای استایل ریلز', 'Remove punctuation (. , ? !) for clean Reels captions')}
          >
            <Eraser size={13} />
            {tr('حذف علائم نگارشی', 'No Punctuation')}
          </button>

          <button
            type="button"
            className={`pill-btn ${cues.some((c) => c.emoji) ? 'active' : ''}`}
            onClick={handleAutoEmoji}
            title={tr('افزودن خودکار ایموجی متناسب با هر جمله (یا پاکسازی)', 'Auto-add smart emojis to cues (or clear)')}
          >
            <Smile size={13} />
            {cues.some((c) => c.emoji) ? tr('پاک کردن ایموجی‌ها', 'Clear Emojis') : tr('ایموجی خودکار', 'Auto Emoji')}
          </button>

          <button
            type="button"
            className={`pill-btn ${groupMode ? 'active' : ''}`}
            onClick={() => {
              setGroupMode((v) => !v);
              setSelectedIds(new Set());
            }}
            title={tr('انتخاب چند خط همزمان برای حذف، ادغام یا شیفت گروهی', 'Select multiple cues to merge, shift, or delete together')}
          >
            <CheckSquare size={13} />
            {tr('انتخاب گروهی', 'Group Edit')}
          </button>

          {warningCount > 0 && (
            <button
              type="button"
              className={`pill-btn warn-pill ${onlyWarnings ? 'active' : ''}`}
              onClick={() => setOnlyWarnings((v) => !v)}
            >
              <AlertTriangle size={13} />
              {tr(`هشدار خوانایی (${warningCount})`, `QC Warnings (${warningCount})`)}
            </button>
          )}

          {cutCueCount > 0 && (
            <button
              type="button"
              className="pill-btn warn-pill active"
              onClick={() => {
                onChangeCues(cues.map((c) => (c.cutFromVideo ? { ...c, cutFromVideo: false } : c)), 'لغو برش‌های متنی');
                flashNotice(tr('تمام علامت‌های برش از ویدیو پاک شد.', 'Cleared all cut-from-video markers.'));
              }}
              title={tr('کلیک برای لغو تمام برش‌های متنی (Descript Cut)', 'Click to clear all Cut-from-Video markers')}
            >
              <Scissors size={13} />
              {tr(`برش از ویدیو (${cutCueCount} خط) ✕`, `Cut Scenes (${cutCueCount}) ✕`)}
            </button>
          )}

          {words && words.length > 0 && (
            <div className="seg-group" title={tr('بازچینی خودکار طول خطوط', 'Re-segment cue lengths')}>
              <button
                type="button"
                className={segPreset === 'standard' ? 'active' : ''}
                onClick={() => handleResegment('standard')}
              >
                {tr('استاندارد', 'Standard')}
              </button>
              <button
                type="button"
                className={segPreset === 'short' ? 'active' : ''}
                onClick={() => handleResegment('short')}
              >
                {tr('کوتاه', 'Short')}
              </button>
              <button
                type="button"
                className={segPreset === 'reels' ? 'active' : ''}
                onClick={() => handleResegment('reels')}
              >
                {tr('ریلز', 'Reels')}
              </button>
            </div>
          )}
        </div>

        {showDict && (
          <div className="collapsible-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 12.5 }}>
                <BookA size={13} style={{ verticalAlign: 'middle', marginInlineEnd: 5 }} />
                {tr('واژه‌نامه اصلاح خودکار (نام برندها و کلمات پرتکرار)', 'Custom Dictionary (Auto-Correct Brand & Recurring Words)')}
              </strong>
              <label className="switch-label" style={{ fontSize: 11.5 }}>
                <input
                  type="checkbox"
                  checked={dictAutoApply}
                  onChange={(e) => {
                    setDictAutoApply(e.target.checked);
                    setAutoApplyDictionary(e.target.checked);
                  }}
                />
                <span>{tr('اعمال خودکار روی پروژه‌های جدید', 'Auto-apply on new transcriptions')}</span>
              </label>
            </div>
            <div className="inline-form">
              <input
                type="text"
                dir="auto"
                placeholder={tr('غلط رایج (مثلاً: چت جی پی تی)', 'Wrong word (e.g. chat gpt)')}
                value={newDictFrom}
                onChange={(e) => setNewDictFrom(e.target.value)}
              />
              <input
                type="text"
                dir="auto"
                placeholder={tr('اصلاح درست (مثلاً: ChatGPT)', 'Correct form (e.g. ChatGPT)')}
                value={newDictTo}
                onChange={(e) => setNewDictTo(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!newDictFrom.trim()) return;
                  setDictRules(addDictionaryRule(newDictFrom, newDictTo));
                  setNewDictFrom('');
                  setNewDictTo('');
                }}
              >
                <Plus size={13} />
                {tr('افزودن', 'Add')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  const res = applyDictionaryToCues(cues, dictRules);
                  if (res.count === 0) {
                    flashNotice(tr('موردی از واژه‌نامه در این زیرنویس پیدا نشد.', 'No dictionary matches found in this project.'));
                  } else {
                    onChangeCues(res.cues, 'اعمال واژه‌نامه');
                    flashNotice(tr(`${res.count} کلمه با واژه‌نامه اختصاصی اصلاح شد!`, `Fixed ${res.count} occurrences from dictionary!`));
                  }
                }}
              >
                {tr('اعمال روی این پروژه', 'Apply Now')}
              </button>
            </div>
            <div className="dict-rules-list">
              {dictRules.map((r) => (
                <div key={r.id} className={`dict-rule-chip ${r.enabled ? '' : 'disabled'}`}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={() => setDictRules(toggleDictionaryRule(r.id))}
                    />
                    <span>{r.from}</span>
                    <span style={{ opacity: 0.6 }}>→</span>
                    <strong>{r.to}</strong>
                  </label>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={() => setDictRules(deleteDictionaryRule(r.id))}
                    aria-label={tr('حذف قاعده', 'Delete rule')}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {showReplace && (
          <div className="collapsible-box">
            <div className="inline-form">
              <input
                type="text"
                placeholder={tr('متن فعلی...', 'Find text...')}
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
              />
              <input
                type="text"
                placeholder={tr('جایگزین با...', 'Replace with...')}
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handleRunReplace}>
                {tr('جایگزین کن', 'Replace All')}
              </button>
            </div>
          </div>
        )}

        {showTimingTools && (
          <div className="collapsible-box">
            <div className="timing-row">
              <span className="mini-label">{tr('شیفت سریع کل زیرنویس:', 'Quick Shift All Cues:')}</span>
              <div className="btn-strip" dir="ltr">
                {[-1, -0.5, -0.1, 0.1, 0.5, 1].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      onChangeCues(shiftCues(cues, d), `شیفت ${d}s`);
                      flashNotice(tr(`کل زیرنویس ${d > 0 ? '+' : ''}${d} ثانیه جابه‌جا شد.`, `Shifted all cues by ${d > 0 ? '+' : ''}${d}s`));
                    }}
                  >
                    {d > 0 ? `+${d}s` : `${d}s`}
                  </button>
                ))}
              </div>
            </div>
            <div className="timing-row">
              <span className="mini-label">{tr('شیفت دقیق (میلی‌ثانیه):', 'Exact Shift (ms):')}</span>
              <div className="inline-form compact">
                <input
                  type="number"
                  dir="ltr"
                  value={customShiftMs}
                  onChange={(e) => setCustomShiftMs(e.target.value)}
                  style={{ width: 96 }}
                />
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => {
                    const ms = Number(customShiftMs);
                    if (!Number.isFinite(ms) || ms === 0) return;
                    onChangeCues(shiftCues(cues, ms / 1000), 'شیفت دقیق');
                    flashNotice(tr(`${ms > 0 ? '+' : ''}${ms} میلی‌ثانیه اعمال شد.`, `Shifted by ${ms > 0 ? '+' : ''}${ms}ms`));
                  }}
                >
                  {tr('اعمال', 'Apply')}
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  title="FPS 23.976 → 25"
                  onClick={() => {
                    onChangeCues(stretchCues(cues, 23.976 / 25), 'همگام‌سازی FPS');
                    flashNotice(tr('تبدیل FPS (23.976 → 25) اعمال شد.', 'Converted FPS 23.976 → 25'));
                  }}
                >
                  23.976→25 FPS
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  title="FPS 25 → 23.976"
                  onClick={() => {
                    onChangeCues(stretchCues(cues, 25 / 23.976), 'همگام‌سازی FPS');
                    flashNotice(tr('تبدیل FPS (25 → 23.976) اعمال شد.', 'Converted FPS 25 → 23.976'));
                  }}
                >
                  25→23.976 FPS
                </button>
              </div>
            </div>
          </div>
        )}

        {groupMode && (
          <div className="group-edit-bar">
            <div className="group-edit-meta">
              <strong>{tr(`ویرایش گروهی (${selectedIds.size} انتخاب‌شده)`, `Group Edit (${selectedIds.size} selected)`)}</strong>
              <button
                type="button"
                className="micro-btn"
                onClick={() => {
                  if (selectedIds.size === visibleCues.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(visibleCues.map((v) => v.cue.id)));
                  }
                }}
              >
                {selectedIds.size === visibleCues.length && visibleCues.length > 0
                  ? tr('لغو انتخاب همه', 'Deselect All')
                  : tr('انتخاب همه', 'Select All')}
              </button>
            </div>
            <div className="btn-row wrap">
              <button type="button" className="pill-btn" disabled={selectedIds.size < 2} onClick={handleGroupMerge}>
                <Combine size={12} />
                {tr('ادغام انتخاب‌شده‌ها', 'Merge Selected')}
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupShift(-0.5)} dir="ltr">
                -0.5s
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupShift(0.5)} dir="ltr">
                +0.5s
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('1')}>
                {tr('گوینده ۱', 'Speaker 1')}
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('2')}>
                {tr('گوینده ۲', 'Speaker 2')}
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('3')}>
                {tr('گوینده ۳', 'Speaker 3')}
              </button>
              <button
                type="button"
                className="pill-btn warn-pill"
                disabled={!selectedIds.size}
                onClick={handleGroupDelete}
              >
                <Trash2 size={12} />
                {tr('حذف انتخاب‌شده‌ها', 'Delete Selected')}
              </button>
            </div>
          </div>
        )}

        {statusNotice && <div className="inline-toast">{statusNotice}</div>}
      </div>

      {/* Cue List */}
      <div className="cue-list">
        {visibleCues.length === 0 ? (
          <div className="empty-mini">
            {cues.length === 0
              ? 'هنوز خط زیرنویسی وجود ندارد. روی «خط جدید در الان» کلیک کنید یا ویدیو را تبدیل کنید.'
              : 'موردی با این فیلتر پیدا نشد.'}
          </div>
        ) : (
          visibleCues.map(({ cue, index, qc }) => {
            const isActive = cue.id === activeCueId;
            const isSelected = cue.id === selectedCueId;
            const isChecked = selectedIds.has(cue.id);
            return (
              <div
                key={`${cue.id}-${index}`}
                className={`cue-card ${isActive ? 'playing-now' : ''} ${isSelected ? 'selected' : ''} ${isChecked ? 'group-checked' : ''} ${cue.hidden ? 'cue-hidden' : ''} ${cue.cutFromVideo ? 'cue-cut' : ''}`}
                onClick={() => (groupMode ? toggleSelectId(cue.id) : onSelectCue(cue.id))}
              >
                <div className="cue-card-head">
                  {groupMode && (
                    <button
                      type="button"
                      className={`cue-check-btn ${isChecked ? 'checked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectId(cue.id);
                      }}
                      aria-label="انتخاب این خط"
                    >
                      {isChecked ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className="cue-num-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectCue(cue.id);
                      onSeek(cue.start);
                    }}
                    title="پرش به این لحظه در ویدیو"
                  >
                    #{cue.id}
                  </button>

                  <div className="cue-time-inputs" dir="ltr">
                    <input
                      type="text"
                      defaultValue={formatSrtTime(cue.start)}
                      key={`s-${cue.id}-${cue.start}`}
                      onBlur={(e) => handleTimeEdit(index, 'start', e.target.value)}
                      aria-label="زمان شروع"
                    />
                    <button
                      type="button"
                      className="micro-btn"
                      title="تنظیم شروع به زمان فعلی ویدیو"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateCueField(index, {
                          start: Number(currentTime.toFixed(3)),
                          end: Math.max(Number((currentTime + 0.5).toFixed(3)), cue.end),
                        });
                      }}
                    >
                      شروع=الان
                    </button>
                    <span className="arrow">→</span>
                    <input
                      type="text"
                      defaultValue={formatSrtTime(cue.end)}
                      key={`e-${cue.id}-${cue.end}`}
                      onBlur={(e) => handleTimeEdit(index, 'end', e.target.value)}
                      aria-label="زمان پایان"
                    />
                    <button
                      type="button"
                      className="micro-btn"
                      title="تنظیم پایان به زمان فعلی ویدیو"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateCueField(index, {
                          end: Math.max(Number((cue.start + 0.25).toFixed(3)), Number(currentTime.toFixed(3))),
                        });
                      }}
                    >
                      پایان=الان
                    </button>
                  </div>

                  <div className="cue-badges">
                    <span className={`qc-chip ${qc.cps > 24 ? 'warn' : ''}`} title="سرعت خواندن (کاراکتر در ثانیه)">
                      {qc.cps} c/s
                    </span>
                    {qc.issues.includes('overlap') && <span className="qc-chip danger">هم‌پوشانی</span>}
                  </div>
                </div>

                <textarea
                  className="cue-textarea"
                  rows={cue.text.includes('\n') ? 2 : 1}
                  dir="auto"
                  value={cue.text}
                  onChange={(e) => updateCueField(index, { text: e.target.value })}
                />

                {cue.secondaryText !== undefined && (
                  <input
                    type="text"
                    className="cue-secondary-input"
                    dir="auto"
                    placeholder="خط دوم (دوزبانه)..."
                    value={cue.secondaryText}
                    onChange={(e) =>
                      updateCueField(index, { secondaryText: e.target.value || undefined })
                    }
                  />
                )}

                <div className="cue-actions-row">
                  <button
                    type="button"
                    className="micro-action"
                    disabled={translatingCueId === cue.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTranslateSingleCue(cue);
                    }}
                    title="ترجمه همین خط با TinyTranslate"
                  >
                    <Languages size={12} />
                    {translatingCueId === cue.id ? tr('در حال ترجمه...', 'Translating...') : tr('ترجمه', 'Translate')}
                  </button>
                  <button
                    type="button"
                    className={`micro-action ${cue.emoji ? 'active-chip' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEmojiPickerCueId((prev) => (prev === cue.id ? null : cue.id));
                      setStarPickerCueId(null);
                    }}
                    title={tr('افزودن یا تغییر ایموجی این خط', 'Pick emoji for this cue')}
                  >
                    <Smile size={12} />
                    {cue.emoji || tr('ایموجی', 'Emoji')}
                  </button>
                  <button
                    type="button"
                    className={`micro-action ${cue.highlightWord ? 'active-chip' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setStarPickerCueId((prev) => (prev === cue.id ? null : cue.id));
                      setEmojiPickerCueId(null);
                    }}
                    title={tr('تاکید و رنگی کردن یک کلمه خاص در این خط', 'Emphasize & highlight a specific word')}
                  >
                    <Star size={12} />
                    {cue.highlightWord ? cue.highlightWord : tr('تاکید', 'Star')}
                  </button>
                  <button
                    type="button"
                    className={`micro-action ${cue.cutFromVideo ? 'danger active-chip' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateCueField(index, { cutFromVideo: !cue.cutFromVideo });
                    }}
                    title={tr('حذف این جمله/تپق از تصویر و صدای ویدیوی خروجی (سبک Descript)', 'Cut this sentence from exported video & audio (Descript-style)')}
                  >
                    <Scissors size={12} />
                    {cue.cutFromVideo ? tr('قیچی ✓', 'Cut ✓') : tr('قیچی ویدیو', 'Cut')}
                  </button>
                  <button
                    type="button"
                    className={`micro-action ${expandedCueId === cue.id ? 'active-chip' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedCueId((prev) => (prev === cue.id ? null : cue.id));
                    }}
                    title={tr('ابزارهای بیشتر (گوینده، بالا، ۲ خط، مخفی، PNG، تقسیم، حذف)', 'More tools (Speaker, Top, Break, Hide, PNG, Split, Delete)')}
                  >
                    <MoreHorizontal size={13} />
                    {tr('بیشتر', 'More')}
                  </button>
                </div>

                {expandedCueId === cue.id && (
                  <div className="cue-more-tray">
                    <button
                      type="button"
                      className={`micro-action ${cue.speaker && cue.speaker !== '1' ? 'active-chip' : ''}`}
                      style={
                        cue.speaker && cue.speaker !== '1'
                          ? { borderColor: SPEAKER_COLORS[cue.speaker].color, color: SPEAKER_COLORS[cue.speaker].color }
                          : undefined
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextSpk: SubtitleCue['speaker'] =
                          !cue.speaker || cue.speaker === '1' ? '2' : cue.speaker === '2' ? '3' : '1';
                        updateCueField(index, { speaker: nextSpk === '1' ? undefined : nextSpk });
                      }}
                    >
                      <UserRound size={12} />
                      {cue.speaker ? tr(SPEAKER_COLORS[cue.speaker].label, `Speaker ${cue.speaker}`) : tr('گوینده ۱', 'Speaker 1')}
                    </button>
                    <button
                      type="button"
                      className={`micro-action ${cue.customYPos === 'top' ? 'active-chip' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateCueField(index, { customYPos: cue.customYPos === 'top' ? undefined : 'top' });
                      }}
                    >
                      <ArrowUpToLine size={12} />
                      {cue.customYPos === 'top' ? tr('بالای صفحه ✓', 'Top ✓') : tr('بالا', 'Top')}
                    </button>
                    <button
                      type="button"
                      className="micro-action"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleLineBreak(index);
                      }}
                    >
                      <CornerDownLeft size={12} />
                      {tr('۲ خط', 'Break')}
                    </button>
                    <button
                      type="button"
                      className={`micro-action ${cue.hidden ? 'active-chip' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateCueField(index, { hidden: !cue.hidden });
                      }}
                    >
                      {cue.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                      {cue.hidden ? tr('مخفی', 'Hidden') : tr('نمایش', 'Visible')}
                    </button>
                    {style && (
                      <button
                        type="button"
                        className="micro-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleExportCueSticker(cue);
                        }}
                      >
                        <ImageDown size={12} />
                        PNG
                      </button>
                    )}
                    <button
                      type="button"
                      className="micro-action"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeCues(splitCue(cues, index), 'تقسیم خط');
                      }}
                    >
                      <Scissors size={12} />
                      {tr('تقسیم', 'Split')}
                    </button>
                    {index < cues.length - 1 && (
                      <button
                        type="button"
                        className="micro-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeCues(mergeCueWithNext(cues, index), 'ادغام با بعدی');
                        }}
                      >
                        <Combine size={12} />
                        {tr('ادغام با بعدی', 'Merge Next')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="micro-action danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = cues.filter((_, i) => i !== index).map((c, i) => ({ ...c, id: i + 1 }));
                        onChangeCues(next, 'حذف خط');
                      }}
                      title={tr('حذف این خط', 'Delete cue')}
                    >
                      <Trash2 size={12} />
                      {tr('حذف', 'Delete')}
                    </button>
                  </div>
                )}

                {emojiPickerCueId === cue.id && (
                  <div className="inline-picker-strip" onClick={(e) => e.stopPropagation()}>
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        className={`emoji-pick-btn ${cue.emoji === em ? 'active' : ''}`}
                        onClick={() => {
                          updateCueField(index, { emoji: cue.emoji === em ? undefined : em });
                          setEmojiPickerCueId(null);
                        }}
                      >
                        {em}
                      </button>
                    ))}
                    {cue.emoji && (
                      <button
                        type="button"
                        className="micro-btn"
                        onClick={() => {
                          updateCueField(index, { emoji: undefined });
                          setEmojiPickerCueId(null);
                        }}
                      >
                        {tr('حذف', 'Clear')}
                      </button>
                    )}
                  </div>
                )}

                {starPickerCueId === cue.id && (
                  <div className="inline-picker-strip" onClick={(e) => e.stopPropagation()}>
                    <span className="mini-label">{tr('کلمه کلیدی را لمس کنید:', 'Tap keyword to emphasize:')}</span>
                    {cue.text
                      .replace(/\n+/g, ' ')
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((wd, wi) => {
                        const active = cue.highlightWord?.toLowerCase() === wd.toLowerCase();
                        return (
                          <button
                            key={`${wd}-${wi}`}
                            type="button"
                            className={`pill-btn ${active ? 'active' : ''}`}
                            onClick={() => {
                              updateCueField(index, { highlightWord: active ? undefined : wd });
                              setStarPickerCueId(null);
                            }}
                          >
                            {wd}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
