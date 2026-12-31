import heroData from '../content/hero.json';
import certificatesData from '../content/certificates.json';
import storesData from '../content/stores.json';
import servicesData from '../content/services.json';
import sectorsData from '../content/sectors.json';
import whyData from '../content/why.json';
import siteData from '../content/site.json';
import { loadHeroSequence } from './loader';
import { fetchWorldGeoJson } from './worldGeo';

export interface PreloadSnapshot {
  progress: number; // 0..100
  stage: string;
  done: boolean;
}

export interface FullSitePreloadOptions {
  isPortrait: boolean;
  maxTimeoutMs?: number;
  onProgress?: (snapshot: PreloadSnapshot) => void;
}

const IMAGE_URLS = (() => {
  const urls = new Set<string>();

  // Brand & About photos
  urls.add('/logos/logo-trans.png');
  urls.add('/logos/GMS-Icon.png');
  urls.add('/hero/About-1.jpg');
  urls.add('/hero/About-2.jpg');
  urls.add('/hero/About-3.jpg');

  // Hero pill logos
  (heroData?.hero_section?.pill_logos ?? []).forEach((item) => {
    if (item?.logo) urls.add(item.logo);
  });

  // Certificates & membership logos
  (certificatesData?.items ?? []).forEach((item) => {
    if (item?.logo) urls.add(item.logo);
    if (item?.certificate_image) urls.add(item.certificate_image);
  });

  // Stores gallery images
  (storesData?.ship_supplies ?? []).forEach((item) => {
    if (item?.image) urls.add(item.image);
  });

  // Services blueprints & ship visuals
  const servicesMedia = servicesData?.ship_services?.media;
  if (servicesMedia?.photo) urls.add(servicesMedia.photo);
  if (servicesMedia?.blueprint) urls.add(servicesMedia.blueprint);

  // Contact posters & footer creator logo
  const contactMedia = siteData?.contact_section?.media;
  if (contactMedia?.docked_poster) urls.add(contactMedia.docked_poster);
  if (contactMedia?.departed_poster) urls.add(contactMedia.departed_poster);
  if (siteData?.footer?.creator_logo) urls.add(siteData.footer.creator_logo);

  return Array.from(urls);
})();

const SECONDARY_VIDEO_URLS = (() => {
  const urls = new Set<string>();

  if (sectorsData?.section?.background_video) {
    urls.add(sectorsData.section.background_video);
  }

  (whyData?.why_choose_us ?? []).forEach((item) => {
    if (item?.video) urls.add(item.video);
  });

  const contactMedia = siteData?.contact_section?.media;
  if (contactMedia?.docked_video) urls.add(contactMedia.docked_video);
  if (contactMedia?.departing_video) urls.add(contactMedia.departing_video);
  if (contactMedia?.departed_video) urls.add(contactMedia.departed_video);

  return Array.from(urls);
})();

const HERO_IDLE_VIDEO = heroData?.hero_section?.media?.idle_video ?? '/hero/C0.mp4';
const AUDIO_URL = '/audio.mp3';

function preloadAndDecodeImage(url: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    img.decoding = 'async';

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve();
    };

    const timer = window.setTimeout(finish, timeoutMs);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = url;
  });
}

function preloadVideo(
  url: string,
  targetEvent: 'canplaythrough' | 'loadeddata',
  timeoutMs: number,
  onFraction?: (fraction0to1: number) => void
): Promise<void> {
  if (!url || typeof document === 'undefined') {
    onFraction?.(1);
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    const reportBuffered = () => {
      if (!onFraction || settled) return;
      try {
        if (video.duration > 0 && video.buffered.length > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          const frac = Math.min(0.95, end / video.duration);
          onFraction(frac);
        }
      } catch {
        // Ignore media buffer read issues
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('progress', reportBuffered);
      video.removeEventListener('canplaythrough', finish);
      video.removeEventListener('canplay', finish);
      video.removeEventListener('loadeddata', finish);
      video.removeEventListener('error', finish);
      video.src = '';
      video.load();
      onFraction?.(1);
      resolve();
    };

    const timer = window.setTimeout(finish, timeoutMs);

    video.addEventListener('progress', reportBuffered);
    if (targetEvent === 'canplaythrough') {
      video.addEventListener('canplaythrough', finish, { once: true });
      video.addEventListener('canplay', () => onFraction?.(0.75), { once: true });
    } else {
      video.addEventListener('loadeddata', finish, { once: true });
      video.addEventListener('canplay', finish, { once: true });
    }
    video.addEventListener('error', finish, { once: true });
    video.src = url;
    video.load();
  });
}

function preloadAudio(url: string, timeoutMs = 4500): Promise<void> {
  if (!url || typeof document === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const audio = new Audio();
    audio.preload = 'auto';

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeEventListener('canplaythrough', finish);
      audio.removeEventListener('canplay', finish);
      audio.removeEventListener('error', finish);
      resolve();
    };

    const timer = window.setTimeout(finish, timeoutMs);
    audio.addEventListener('canplaythrough', finish, { once: true });
    audio.addEventListener('canplay', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
    audio.src = url;
    audio.load();
  });
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  workerFn: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const current = items[cursor++];
      await workerFn(current);
    }
  });
  await Promise.all(workers);
}

let activeRunPromise: Promise<void> | null = null;

/**
 * Coordinates full-site preloading across every critical and secondary asset category
 * with weighted real progress (0..100%) and safe per-asset + global timeouts:
 *   - Hero Frame Sequence (170 frames, active orientation only) -> 38%
 *   - Site Images (About, Stores, Services, Logos, Certs, Posters) -> 22%
 *   - Hero Idle Video (`C0.mp4`) -> 15%
 *   - Below-the-fold Videos + Ambient Audio (metadata/first-frame warmup) -> 13%
 *   - 3D Globe GeoJSON + Engine Warmup -> 8%
 *   - Web Fonts (`document.fonts.ready`) -> 4%
 */
export function startFullSitePreload({
  isPortrait,
  maxTimeoutMs = 22000,
  onProgress,
}: FullSitePreloadOptions): Promise<void> {
  if (activeRunPromise) return activeRunPromise;

  const weights = {
    fonts: 0.04,
    frames: 0.38,
    images: 0.22,
    heroVideo: 0.15,
    secondaryMedia: 0.13,
    globe: 0.08,
  };

  const parts = {
    fonts: 0,
    frames: 0,
    images: 0,
    heroVideo: 0,
    secondaryMedia: 0,
    globe: 0,
  };

  let highestPct = 0;
  let finished = false;

  const resolveStageLabel = (): string => {
    if (finished || highestPct >= 100) return 'Ready';
    if (parts.fonts < 1) return 'Loading typography';
    if (parts.frames < 0.85) return 'Loading visual sequence';
    if (parts.images < 0.9) return 'Loading gallery assets';
    if (parts.globe < 1) return 'Preparing global map';
    if (parts.heroVideo < 1 || parts.secondaryMedia < 1) return 'Preparing media';
    return 'Finalizing experience';
  };

  const emit = (forceDone = false) => {
    const raw =
      (parts.fonts * weights.fonts +
        parts.frames * weights.frames +
        parts.images * weights.images +
        parts.heroVideo * weights.heroVideo +
        parts.secondaryMedia * weights.secondaryMedia +
        parts.globe * weights.globe) *
      100;
    const clamped = forceDone ? 100 : Math.min(99.5, Math.max(highestPct, raw));
    highestPct = clamped;
    onProgress?.({
      progress: Math.min(100, Math.round(clamped * 10) / 10),
      stage: resolveStageLabel(),
      done: forceDone,
    });
  };

  const mediaConfig = heroData?.hero_section?.media;
  const activeFramesDir = isPortrait
    ? mediaConfig?.mobile_frames_dir ?? '/frames/hero/mobile'
    : mediaConfig?.desktop_frames_dir ?? '/frames/hero/desktop';
  const frameCount = mediaConfig?.frame_count ?? 170;
  const framePad = mediaConfig?.frame_pad ?? 4;
  const frameExt = mediaConfig?.frame_ext ?? 'webp';

  const fontsTask = (
    typeof document !== 'undefined' && document.fonts?.ready
      ? Promise.race([
          document.fonts.ready.catch(() => undefined),
          new Promise<void>((r) => window.setTimeout(r, 3500)),
        ])
      : Promise.resolve()
  ).then(() => {
    parts.fonts = 1;
    emit();
  });

  // Share the exact FrameSequenceBank cache used by Hero
  const bank = loadHeroSequence({
    framesDir: activeFramesDir,
    frameCount,
    framePad,
    frameExt,
  });
  const unsubFrames = bank.subscribe((loaded, total) => {
    parts.frames = total > 0 ? Math.min(1, loaded / total) : 1;
    emit();
  });
  const framesTask = bank.whenComplete().then(() => {
    unsubFrames();
    parts.frames = 1;
    emit();
  });

  // Preload & decode all site images
  let imagesDone = 0;
  const totalImages = Math.max(1, IMAGE_URLS.length);
  const imagesTask = runPool(IMAGE_URLS, 6, async (url) => {
    await preloadAndDecodeImage(url, 8000);
    imagesDone += 1;
    parts.images = Math.min(1, imagesDone / totalImages);
    emit();
  }).then(() => {
    parts.images = 1;
    emit();
  });

  // Preload hero idle video for immediate motion on reveal
  const heroVideoTask = preloadVideo(HERO_IDLE_VIDEO, 'canplaythrough', 6500, (frac) => {
    if (frac > parts.heroVideo) {
      parts.heroVideo = frac;
      emit();
    }
  }).then(() => {
    parts.heroVideo = 1;
    emit();
  });

  // Warm below-the-fold videos (metadata + initial frame) & ambient audio
  const secondaryTargets = [
    ...SECONDARY_VIDEO_URLS.map((url) => ({ type: 'video' as const, url })),
    { type: 'audio' as const, url: AUDIO_URL },
  ];
  let secondaryDone = 0;
  const totalSecondary = Math.max(1, secondaryTargets.length);
  const secondaryTask = runPool(secondaryTargets, 3, async (target) => {
    if (target.type === 'video') {
      await preloadVideo(target.url, 'loadeddata', 4000);
    } else {
      await preloadAudio(target.url, 4000);
    }
    secondaryDone += 1;
    parts.secondaryMedia = Math.min(1, secondaryDone / totalSecondary);
    emit();
  }).then(() => {
    parts.secondaryMedia = 1;
    emit();
  });

  // Warm and cache Globe GeoJSON data for instantaneous 3D globe rendering
  const globeTask = fetchWorldGeoJson()
    .catch(() => undefined)
    .then(() => {
      parts.globe = 1;
      emit();
    });

  const allTasks = Promise.allSettled([
    fontsTask,
    framesTask,
    imagesTask,
    heroVideoTask,
    secondaryTask,
    globeTask,
  ]);

  const safetyCap = new Promise<void>((resolve) => {
    window.setTimeout(resolve, maxTimeoutMs);
  });

  activeRunPromise = Promise.race([allTasks, safetyCap]).then(() => {
    unsubFrames();
    finished = true;
    parts.fonts = 1;
    parts.frames = 1;
    parts.images = 1;
    parts.heroVideo = 1;
    parts.secondaryMedia = 1;
    parts.globe = 1;
    emit(true);
  });

  return activeRunPromise;
}
