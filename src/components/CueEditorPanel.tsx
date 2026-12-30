import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpToLine,
  CheckSquare,
  Clock,
  Combine,
  Eraser,
  Languages,
  Plus,
  Redo2,
  Replace,
  Scissors,
  Search,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  UserRound,
  Wand2,
} from 'lucide-react';
import { SPEAKER_COLORS, type SubtitleCue, type TranscriptWord } from '../types';
import {
  analyzeCueQuality,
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

interface CueEditorPanelProps {
  cues: SubtitleCue[];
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

  const handleStripPunctuation = () => {
    const cleaned = stripSubtitlePunctuation(cues);
    onChangeCues(cleaned, 'حذف علائم نگارشی');
    flashNotice('علائم نگارشی اضافه (. ، ؟ ! « ») از تمام زیرنویس‌ها حذف شد.');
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
              placeholder="جستجو در زیرنویس..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <button type="button" className="icon-btn" onClick={onUndo} disabled={!canUndo} title="بازگشت (Undo)">
            <Undo2 size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={onRedo} disabled={!canRedo} title="تکرار (Redo)">
            <Redo2 size={15} />
          </button>
          <button
            type="button"
            className={`pill-btn ${showReplace ? 'active' : ''}`}
            onClick={() => setShowReplace((v) => !v)}
            title="جستجو و جایگزینی سراسری"
          >
            <Replace size={13} />
            جایگزینی
          </button>
          <button
            type="button"
            className={`pill-btn ${showTimingTools ? 'active' : ''}`}
            onClick={() => setShowTimingTools((v) => !v)}
            title="همگام‌سازی و شیفت زمان"
          >
            <Clock size={13} />
            زمان‌بندی
          </button>
        </div>

        <div className="toolbar-row wrap">
          <button
            type="button"
            className="pill-btn primary-soft"
            onClick={() => {
              const next = insertCueAt(cues, currentTime);
              onChangeCues(next, 'افزودن خط');
              flashNotice(`خط جدید در ${formatSrtTime(currentTime)} اضافه شد.`);
            }}
          >
            <Plus size={13} />
            خط جدید در الان
          </button>

          <button type="button" className="pill-btn" onClick={handleFixOverlaps}>
            <Wand2 size={13} />
            رفع هم‌پوشانی
          </button>

          <button type="button" className="pill-btn" onClick={handleVirastar}>
            <Sparkles size={13} />
            ویراستار فارسی
          </button>

          <button
            type="button"
            className="pill-btn"
            onClick={handleStripPunctuation}
            title="حذف ویرگول، نقطه و علائم نگارشی برای استایل ریلز"
          >
            <Eraser size={13} />
            حذف علائم نگارشی
          </button>

          <button
            type="button"
            className={`pill-btn ${groupMode ? 'active' : ''}`}
            onClick={() => {
              setGroupMode((v) => !v);
              setSelectedIds(new Set());
            }}
            title="انتخاب چند خط همزمان برای حذف، ادغام یا شیفت گروهی"
          >
            <CheckSquare size={13} />
            انتخاب گروهی
          </button>

          {warningCount > 0 && (
            <button
              type="button"
              className={`pill-btn warn-pill ${onlyWarnings ? 'active' : ''}`}
              onClick={() => setOnlyWarnings((v) => !v)}
            >
              <AlertTriangle size={13} />
              هشدار خوانایی ({warningCount})
            </button>
          )}

          {words && words.length > 0 && (
            <div className="seg-group" title="بازچینی خودکار طول خطوط">
              <button
                type="button"
                className={segPreset === 'standard' ? 'active' : ''}
                onClick={() => handleResegment('standard')}
              >
                استاندارد
              </button>
              <button
                type="button"
                className={segPreset === 'short' ? 'active' : ''}
                onClick={() => handleResegment('short')}
              >
                کوتاه
              </button>
              <button
                type="button"
                className={segPreset === 'reels' ? 'active' : ''}
                onClick={() => handleResegment('reels')}
              >
                ریلز
              </button>
            </div>
          )}
        </div>

        {showReplace && (
          <div className="collapsible-box">
            <div className="inline-form">
              <input
                type="text"
                placeholder="متن فعلی..."
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
              />
              <input
                type="text"
                placeholder="جایگزین با..."
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handleRunReplace}>
                جایگزین کن
              </button>
            </div>
          </div>
        )}

        {showTimingTools && (
          <div className="collapsible-box">
            <div className="timing-row">
              <span className="mini-label">شیفت سریع کل زیرنویس:</span>
              <div className="btn-strip" dir="ltr">
                {[-1, -0.5, -0.1, 0.1, 0.5, 1].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      onChangeCues(shiftCues(cues, d), `شیفت ${d}s`);
                      flashNotice(`کل زیرنویس ${d > 0 ? '+' : ''}${d} ثانیه جابه‌جا شد.`);
                    }}
                  >
                    {d > 0 ? `+${d}s` : `${d}s`}
                  </button>
                ))}
              </div>
            </div>
            <div className="timing-row">
              <span className="mini-label">شیفت دقیق (میلی‌ثانیه):</span>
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
                    flashNotice(`${ms > 0 ? '+' : ''}${ms} میلی‌ثانیه اعمال شد.`);
                  }}
                >
                  اعمال
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  title="تبدیل نرخ فریم ۲۳.۹۷۶ به ۲۵"
                  onClick={() => {
                    onChangeCues(stretchCues(cues, 23.976 / 25), 'همگام‌سازی FPS');
                    flashNotice('تبدیل FPS (23.976 → 25) اعمال شد.');
                  }}
                >
                  23.976→25 FPS
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  title="تبدیل نرخ فریم ۲۵ به ۲۳.۹۷۶"
                  onClick={() => {
                    onChangeCues(stretchCues(cues, 25 / 23.976), 'همگام‌سازی FPS');
                    flashNotice('تبدیل FPS (25 → 23.976) اعمال شد.');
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
              <strong>ویرایش گروهی ({selectedIds.size} انتخاب‌شده)</strong>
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
                {selectedIds.size === visibleCues.length && visibleCues.length > 0 ? 'لغو انتخاب همه' : 'انتخاب همه'}
              </button>
            </div>
            <div className="btn-row wrap">
              <button type="button" className="pill-btn" disabled={selectedIds.size < 2} onClick={handleGroupMerge}>
                <Combine size={12} />
                ادغام انتخاب‌شده‌ها
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupShift(-0.5)} dir="ltr">
                -0.5s
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupShift(0.5)} dir="ltr">
                +0.5s
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('1')}>
                گوینده ۱
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('2')}>
                گوینده ۲
              </button>
              <button type="button" className="pill-btn" disabled={!selectedIds.size} onClick={() => handleGroupSpeaker('3')}>
                گوینده ۳
              </button>
              <button
                type="button"
                className="pill-btn warn-pill"
                disabled={!selectedIds.size}
                onClick={handleGroupDelete}
              >
                <Trash2 size={12} />
                حذف انتخاب‌شده‌ها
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
                className={`cue-card ${isActive ? 'playing-now' : ''} ${isSelected ? 'selected' : ''} ${isChecked ? 'group-checked' : ''}`}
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
                    {translatingCueId === cue.id ? 'در حال ترجمه...' : 'ترجمه خط'}
                  </button>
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
                    title="تغییر گوینده و رنگ دیالوگ"
                  >
                    <UserRound size={12} />
                    {cue.speaker ? SPEAKER_COLORS[cue.speaker].label : 'گوینده ۱'}
                  </button>
                  <button
                    type="button"
                    className={`micro-action ${cue.customYPos === 'top' ? 'active-chip' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateCueField(index, { customYPos: cue.customYPos === 'top' ? undefined : 'top' });
                    }}
                    title="جابه‌جایی موقت همین خط به بالای ویدیو"
                  >
                    <ArrowUpToLine size={12} />
                    {cue.customYPos === 'top' ? 'بالای صفحه ✓' : 'بالا'}
                  </button>
                  <button
                    type="button"
                    className="micro-action"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeCues(splitCue(cues, index), 'تقسیم خط');
                    }}
                    title="تقسیم به دو خط"
                  >
                    <Scissors size={12} />
                    تقسیم
                  </button>
                  {index < cues.length - 1 && (
                    <button
                      type="button"
                      className="micro-action"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeCues(mergeCueWithNext(cues, index), 'ادغام با بعدی');
                      }}
                      title="ادغام با خط بعدی"
                    >
                      <Combine size={12} />
                      ادغام با بعدی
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
                    title="حذف این خط"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
