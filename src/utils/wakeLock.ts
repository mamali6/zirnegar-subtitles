// Screen Wake Lock helper so mobile phones don't sleep during long transcriptions or video/OCR processing

export interface WakeLockHandle {
  release: () => Promise<void>;
}

export async function acquireWakeLock(): Promise<WakeLockHandle> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return { release: async () => {} };
    const sentinel = await nav.wakeLock.request('screen');
    return {
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // ignore
        }
      },
    };
  } catch {
    return { release: async () => {} };
  }
}
