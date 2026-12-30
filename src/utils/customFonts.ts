// Custom user font uploader (.ttf / .otf / .woff2) persisted in IndexedDB
// Registers via CSS FontFace API so custom fonts render on live preview & Hardsub canvas.

export interface CustomFontRecord {
  id: string;
  family: string;
  fileName: string;
  data: ArrayBuffer;
  createdAt: number;
}

const DB_NAME = 'zirnegar-custom-fonts-db';
const STORE = 'fonts';

function openFontDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const loadedFamilies = new Set<string>();

async function registerFontFace(family: string, data: ArrayBuffer): Promise<void> {
  if (loadedFamilies.has(family)) return;
  const face = new FontFace(family, data.slice(0));
  await face.load();
  document.fonts.add(face);
  loadedFamilies.add(family);
}

export async function listAndLoadCustomFonts(): Promise<Array<{ id: string; family: string; fileName: string }>> {
  try {
    const db = await openFontDB();
    const records = await new Promise<CustomFontRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as CustomFontRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    for (const r of records) {
      await registerFontFace(r.family, r.data).catch(() => {});
    }
    return records.map((r) => ({ id: r.id, family: r.family, fileName: r.fileName }));
  } catch {
    return [];
  }
}

export async function addCustomFontFile(file: File): Promise<{ id: string; family: string; fileName: string }> {
  const buf = await file.arrayBuffer();
  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9\u0600-\u06FF _-]/g, '').trim() || 'CustomFont';
  const family = `UserFont_${baseName.slice(0, 28)}`;
  await registerFontFace(family, buf);

  const record: CustomFontRecord = {
    id: `cf_${Date.now()}`,
    family,
    fileName: file.name,
    data: buf,
    createdAt: Date.now(),
  };

  const db = await openFontDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return { id: record.id, family: record.family, fileName: record.fileName };
}

export async function deleteCustomFont(id: string): Promise<void> {
  const db = await openFontDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
