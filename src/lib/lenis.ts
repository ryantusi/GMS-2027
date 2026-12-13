import Lenis from 'lenis';
import { gsap, ScrollTrigger } from './scroll';

let lenisInstance: Lenis | null = null;
let tickerCallback: ((time: number) => void) | null = null;

/**
 * Creates or returns the single Lenis instance wired to GSAP ScrollTrigger
 * exactly as specified in docs/lenis.md.
 */
export function initLenis(): Lenis {
  if (lenisInstance) {
    return lenisInstance;
  }

  const lenis = new Lenis();
  lenis.on('scroll', ScrollTrigger.update);

  tickerCallback = (time: number) => {
    lenis.raf(time * 1000);
  };

  gsap.ticker.add(tickerCallback);
  gsap.ticker.lagSmoothing(0);

  lenisInstance = lenis;
  return lenis;
}

export function getLenis(): Lenis | null {
  return lenisInstance;
}

export function stopLenis(): void {
  lenisInstance?.stop();
}

export function startLenis(): void {
  lenisInstance?.start();
}

export function scrollToTarget(
  target: string | number | HTMLElement,
  options: { offset?: number; duration?: number; onComplete?: () => void } = {}
): void {
  if (!lenisInstance) return;
  lenisInstance.scrollTo(target, {
    offset: options.offset ?? -72,
    duration: options.duration ?? 1.4,
    onComplete: options.onComplete,
  });
}

/** Navigates directly to the docked interactive state of the Locations (`#network`) section. */
export function scrollToLocations(): void {
  const networkEl = document.getElementById('network');
  const networkTrigger = networkEl
    ? ScrollTrigger.getAll().find((st) => st.trigger === networkEl && st.vars.pin)
    : null;

  if (networkTrigger) {
    const targetY =
      networkTrigger.start + (networkTrigger.end - networkTrigger.start) * 0.88;
    scrollToTarget(targetY, { offset: 0 });
    return;
  }

  const offset = window.innerWidth >= 1024 ? -72 : -64;
  scrollToTarget('#network', { offset });
}

/** Navigates directly to the Sectors (`#sectors`) view where all sector cards are revealed. */
export function scrollToSectors(): void {
  const sectorsEl = document.getElementById('sectors');
  const sectorsTrigger = sectorsEl
    ? ScrollTrigger.getAll().find((st) => st.trigger === sectorsEl && st.vars.pin)
    : null;

  if (sectorsTrigger) {
    const targetY =
      sectorsTrigger.start + (sectorsTrigger.end - sectorsTrigger.start) * 0.65;
    scrollToTarget(targetY, { offset: 0 });
    return;
  }

  scrollToTarget('#sectors', { offset: 0 });
}

/**
 * Navigates to the pinned `#services` sequence.
 * Defaults to `0.99` where all 9 service cards are revealed, or a specific progress
 * so scrolling opens up through the chosen service card.
 */
export function scrollToServices(targetProgress = 0.99): void {
  const servicesEl = document.getElementById('services');
  const servicesTrigger = servicesEl
    ? ScrollTrigger.getAll().find((st) => st.trigger === servicesEl && st.vars.pin)
    : null;

  if (servicesTrigger) {
    const clampedProgress = Math.max(0, Math.min(0.995, targetProgress));
    const targetY =
      servicesTrigger.start +
      (servicesTrigger.end - servicesTrigger.start) * clampedProgress;
    scrollToTarget(targetY, { offset: 0 });
    return;
  }

  scrollToTarget('#services', { offset: 0 });
}

export const scrollToSection = scrollToTarget;

export function destroyLenis(): void {
  if (tickerCallback) {
    gsap.ticker.remove(tickerCallback);
    tickerCallback = null;
  }
  if (lenisInstance) {
    lenisInstance.destroy();
    lenisInstance = null;
  }
}
