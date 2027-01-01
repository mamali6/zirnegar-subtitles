import type { SubtitleCue } from '../types';

export interface DictionaryRule {
  id: string;
  from: string;
  to: string;
  enabled: boolean;
}

const DICT_KEY = 'zirnegar-custom-dictionary-v1';
const AUTO_APPLY_KEY = 'zirnegar-custom-dict-auto-v1';

const STARTER_RULES: DictionaryRule[] = [
  { id: 'd_chatgpt', from: 'چت جی پی تی', to: 'ChatGPT', enabled: true },
  { id: 'd_instagram', from: 'اینستا گرام', to: 'اینستاگرام', enabled: true },
  { id: 'd_youtube', from: 'یو تیوب', to: 'یوتیوب', enabled: true },
  { id: 'd_ai', from: 'ای آی', to: 'AI', enabled: false },
];

export function loadDictionaryRules(): DictionaryRule[] {
  try {
    const raw = localStorage.getItem(DICT_KEY);
    if (!raw) return STARTER_RULES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : STARTER_RULES;
  } catch {
    return STARTER_RULES;
  }
}

export function saveDictionaryRules(rules: DictionaryRule[]): DictionaryRule[] {
  try {
    localStorage.setItem(DICT_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
  return rules;
}

export function addDictionaryRule(from: string, to: string): DictionaryRule[] {
  const f = from.trim();
  const t = to.trim();
  if (!f) return loadDictionaryRules();
  const cur = loadDictionaryRules().filter((r) => r.from.toLowerCase() !== f.toLowerCase());
  const next: DictionaryRule[] = [
    { id: `dr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, from: f, to: t, enabled: true },
    ...cur,
  ];
  return saveDictionaryRules(next);
}

export function deleteDictionaryRule(id: string): DictionaryRule[] {
  return saveDictionaryRules(loadDictionaryRules().filter((r) => r.id !== id));
}

export function toggleDictionaryRule(id: string): DictionaryRule[] {
  return saveDictionaryRules(
    loadDictionaryRules().map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
  );
}

export function getAutoApplyDictionary(): boolean {
  try {
    const v = localStorage.getItem(AUTO_APPLY_KEY);
    return v === null ? true : v === '1';
  } catch {
    return true;
  }
}

export function setAutoApplyDictionary(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_APPLY_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyDictionaryToText(text: string, rules: DictionaryRule[]): { text: string; replacements: number } {
  let out = text;
  let replacements = 0;
  for (const r of rules) {
    if (!r.enabled || !r.from.trim()) continue;
    const re = new RegExp(escapeRegExp(r.from.trim()), 'gi');
    out = out.replace(re, () => {
      replacements++;
      return r.to;
    });
  }
  return { text: out, replacements };
}

export function applyDictionaryToCues(
  cues: SubtitleCue[],
  rules = loadDictionaryRules()
): { cues: SubtitleCue[]; count: number } {
  const active = rules.filter((r) => r.enabled && r.from.trim());
  if (!active.length) return { cues, count: 0 };
  let total = 0;
  const next = cues.map((c) => {
    const tRes = applyDictionaryToText(c.text, active);
    total += tRes.replacements;
    let sec = c.secondaryText;
    if (sec) {
      const sRes = applyDictionaryToText(sec, active);
      sec = sRes.text;
      total += sRes.replacements;
    }
    if (tRes.text === c.text && sec === c.secondaryText) return c;
    return { ...c, text: tRes.text, secondaryText: sec };
  });
  return { cues: next, count: total };
}
