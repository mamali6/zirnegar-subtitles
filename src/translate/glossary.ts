// Translation Glossary / Do-Not-Translate Terms
// Masks protected terms before sending to TinyTranslate and restores exact replacements afterward.

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string; // If equal to source or empty, preserves source verbatim
}

const STORAGE_KEY = 'zirnegar-glossary-v1';

export function loadGlossary(): GlossaryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGlossary(entries: GlossaryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore
  }
}

export function maskWithGlossary(
  text: string,
  entries: GlossaryEntry[]
): { masked: string; restore: (translated: string) => string } {
  const valid = entries
    .filter((e) => e.source.trim().length > 0)
    .sort((a, b) => b.source.length - a.source.length);

  if (!valid.length) {
    return { masked: text, restore: (t) => t };
  }

  let masked = text;
  const replacements: Array<{ token: string; value: string }> = [];

  valid.forEach((entry, idx) => {
    const escaped = entry.source.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'gi');
    if (re.test(masked)) {
      const token = `ZGLOSS${idx}Z`;
      const targetVal = entry.target.trim() || entry.source.trim();
      masked = masked.replace(re, token);
      replacements.push({ token, value: targetVal });
    }
  });

  const restore = (translated: string) => {
    let out = translated;
    for (const r of replacements) {
      // Match even if translator changed case or added light spacing around token
      const tokenRe = new RegExp(r.token.replace(/(\d+)/, '\\s*$1\\s*'), 'gi');
      out = out.replace(tokenRe, r.value);
    }
    return out;
  };

  return { masked, restore };
}
