export interface FrameManifestConfig {
  framesDir: string;
  frameCount: number;
  framePad?: number;
  frameExt?: string;
  idleVideoUrl?: string;
}

export interface FrameSequenceBank {
  frameCount: number;
  frames: (HTMLImageElement | null)[];
  getNearestFrame: (index: number) => HTMLImageElement | null;
  getLoadedCount: () => number;
  isComplete: () => boolean;
  subscribe: (listener: (loadedCount: number, totalCount: number) => void) => () => void;
  whenComplete: () => Promise<void>;
}

const sequenceCache = new Map<string, FrameSequenceBank>();

export function formatFrameUrl(
  dir: string,
  index1Based: number,
  pad = 4,
  ext = 'webp'
): string {
  const padded = String(index1Based).padStart(pad, '0');
  return `${dir}/${padded}.${ext}`;
}

function loadSingleImage(url: string, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    img.decoding = 'async';

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => finish(img))
          .catch(() => finish(img));
      } else {
        finish(img);
      }
    };

    img.onerror = () => finish(null);
    img.src = url;
  });
}

/**
 * Shared Hero frame sequence loader (`src/lib/loader.ts`):
 * - Caches one `FrameSequenceBank` per `(framesDir, frameCount)` so the Preloader
 *   and `FrameSequence` share the exact same decoded `HTMLImageElement` array
 *   without ever double-fetching a single frame.
 * - Loads Frame 0, last frame, and sparse key frames first for instant scrub usability,
 *   then fills every remaining frame with bounded concurrency.
 * - Emits live settled-frame progress via `subscribe()` / `whenComplete()` so the
 *   unified full-site asset preloader owns `loadProgress` cleanly.
 */
export function loadHeroSequence(
  config: FrameManifestConfig,
  onCriticalProgress?: (progress0to100: number) => void,
  onFrameDecoded?: () => void
): FrameSequenceBank {
  const cacheKey = `${config.framesDir}:${config.frameCount}`;
  const existing = sequenceCache.get(cacheKey);
  if (existing) {
    if (existing.isComplete()) {
      onCriticalProgress?.(100);
    }
    return existing;
  }

  const { framesDir, frameCount, framePad = 4, frameExt = 'webp' } = config;
  const frames: (HTMLImageElement | null)[] = new Array(frameCount).fill(null);
  const listeners = new Set<(loadedCount: number, totalCount: number) => void>();
  let settledCount = 0;
  let completed = false;
  let resolveComplete!: () => void;

  const completePromise = new Promise<void>((resolve) => {
    resolveComplete = resolve;
  });

  const notifyListeners = () => {
    listeners.forEach((fn) => fn(settledCount, frameCount));
  };

  const getNearestFrame = (targetIdx: number): HTMLImageElement | null => {
    const clamped = Math.max(0, Math.min(frameCount - 1, Math.round(targetIdx)));
    if (frames[clamped]) return frames[clamped];

    for (let offset = 1; offset < frameCount; offset++) {
      const prev = clamped - offset;
      const next = clamped + offset;
      if (prev >= 0 && frames[prev]) return frames[prev];
      if (next < frameCount && frames[next]) return frames[next];
    }
    return null;
  };

  const bank: FrameSequenceBank = {
    frameCount,
    frames,
    getNearestFrame,
    getLoadedCount: () => settledCount,
    isComplete: () => completed,
    subscribe: (listener) => {
      listeners.add(listener);
      listener(settledCount, frameCount);
      return () => {
        listeners.delete(listener);
      };
    },
    whenComplete: () => completePromise,
  };

  sequenceCache.set(cacheKey, bank);

  // Build priority order: Frame 0, last frame, every 8th frame, then remaining frames
  const sparseSet = new Set<number>([0, frameCount - 1]);
  for (let i = 0; i < frameCount; i += 8) {
    sparseSet.add(i);
  }
  const sparseIndices = Array.from(sparseSet).sort((a, b) => a - b);
  const remainingIndices: number[] = [];
  for (let i = 0; i < frameCount; i++) {
    if (!sparseSet.has(i)) remainingIndices.push(i);
  }

  let sparseSettled = 0;
  const totalSparse = Math.max(1, sparseIndices.length);

  const loadPool = async (indices: number[], concurrency: number, isSparse: boolean) => {
    let cursor = 0;
    const worker = async () => {
      while (cursor < indices.length) {
        const idx = indices[cursor++];
        const url = formatFrameUrl(framesDir, idx + 1, framePad, frameExt);
        const img = await loadSingleImage(url);
        if (img) {
          frames[idx] = img;
          onFrameDecoded?.();
        }
        settledCount += 1;
        if (isSparse) {
          sparseSettled += 1;
          onCriticalProgress?.(Math.min(100, Math.round((sparseSettled / totalSparse) * 100)));
        }
        notifyListeners();
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, indices.length) }, () => worker());
    await Promise.all(workers);
  };

  (async () => {
    await loadPool(sparseIndices, 6, true);
    await loadPool(remainingIndices, 8, false);
    completed = true;
    notifyListeners();
    resolveComplete();
  })();

  return bank;
}
