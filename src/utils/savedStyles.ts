import type { SubtitleStyleConfig } from '../types';

export interface SavedStyleTemplate {
  id: string;
  name: string;
  style: SubtitleStyleConfig;
  createdAt: number;
}

const STORAGE_KEY = 'zirnegar-saved-styles-v1';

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

export function saveCustomStyleTemplate(name: string, style: SubtitleStyleConfig): SavedStyleTemplate[] {
  const list = loadSavedStyles();
  const next: SavedStyleTemplate[] = [
    { id: `st_${Date.now()}`, name: name.trim() || 'قالب من', style: { ...style }, createdAt: Date.now() },
    ...list,
  ].slice(0, 24);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomStyleTemplate(id: string): SavedStyleTemplate[] {
  const next = loadSavedStyles().filter((s) => s.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
