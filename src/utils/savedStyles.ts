import type { SubtitleStyleConfig } from '../types';

export interface SavedStyleTemplate {
  id: string;
  name: string;
  style: SubtitleStyleConfig;
  createdAt: number;
}

const STORAGE_KEY = 'zirnegar-saved-styles-v1';
const DEFAULT_KIT_KEY = 'zirnegar-default-brand-kit-id-v1';

export function loadSavedStyles(): SavedStyleTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getDefaultBrandKitId(): string {
  try {
    return localStorage.getItem(DEFAULT_KIT_KEY) || '';
  } catch {
    return '';
  }
}

export function setDefaultBrandKitId(id: string): void {
  try {
    if (!id) localStorage.removeItem(DEFAULT_KIT_KEY);
    else localStorage.setItem(DEFAULT_KIT_KEY, id);
  } catch {
    // ignore
  }
}

export function getDefaultBrandKitStyle(): SubtitleStyleConfig | null {
  const id = getDefaultBrandKitId();
  if (!id) return null;
  const hit = loadSavedStyles().find((s) => s.id === id);
  return hit ? { ...hit.style } : null;
}

export function saveCustomStyleTemplate(name: string, style: SubtitleStyleConfig): SavedStyleTemplate[] {
  const list = loadSavedStyles();
  const next: SavedStyleTemplate[] = [
    { id: `st_${Date.now()}`, name: name.trim() || 'قالب برند من', style: { ...style }, createdAt: Date.now() },
    ...list,
  ].slice(0, 30);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomStyleTemplate(id: string): SavedStyleTemplate[] {
  const next = loadSavedStyles().filter((s) => s.id !== id);
  if (getDefaultBrandKitId() === id) {
    setDefaultBrandKitId('');
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function exportBrandKitsJson(): string {
  return JSON.stringify({ version: 1, templates: loadSavedStyles() }, null, 2);
}

export function importBrandKitsJson(raw: string): { templates: SavedStyleTemplate[]; added: number } {
  const parsed = JSON.parse(raw);
  const incoming: SavedStyleTemplate[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.templates)
      ? parsed.templates
      : [];
  const valid = incoming.filter((t) => t && typeof t.name === 'string' && t.style && typeof t.style === 'object');
  const existing = loadSavedStyles();
  const existingIds = new Set(existing.map((e) => e.id));
  const fresh = valid.map((v, i) => ({
    ...v,
    id: existingIds.has(v.id) ? `st_${Date.now()}_${i}` : v.id || `st_${Date.now()}_${i}`,
  }));
  const merged = [...fresh, ...existing].slice(0, 30);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore
  }
  return { templates: merged, added: fresh.length };
}
