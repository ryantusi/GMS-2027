import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gsap, ScrollTrigger, useGSAP } from '../../lib/scroll';
import { useAppStore } from '../../lib/store';
import { startLenis, stopLenis } from '../../lib/lenis';
import { startFullSitePreload } from '../../lib/assetPreloader';
import siteData from '../../content/site.json';

type PreloaderPhase = 'video' | 'bar' | 'splitting';

interface SplitBarSpec {
  index: number;
  leftPct: number;
  rightPct: number;
  seamLeftPct: number;
  direction: -1 | 1; // -1 slides UP, +1 slides DOWN
  order: number; // Center-outward stagger rank
}

function buildSplitBars(count: number): SplitBarSpec[] {
  const widthPct = 100 / count;
  const center = (count - 1) / 2;
  const overlap = 0.14;

  return Array.from({ length: count }, (_, index) => {
    const rawLeft = index * widthPct;
    const rawRight = 100 - (index + 1) * widthPct;
    return {
      index,
      leftPct: Math.max(0, rawLeft - (index > 0 ? overlap : 0)),
      rightPct: Math.max(0, rawRight - (index < count - 1 ? overlap : 0)),
      seamLeftPct: rawLeft,
      direction: index % 2 === 0 ? -1 : 1,
      order: Math.abs(index - center),
    };
  });
}

function detectPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(orientation: portrait)').matches;
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Section 1: Sequenced Cinematic Preloader
 * - Stage 1 ('video'): Exclusively plays the orientation-matched GMS medallion intro video
 *   from frame 0 over a matched studio gradient backdrop — zero loading bar clutter and zero
 *   competing heavy downloads stalling the video. Never calls `video.load()` after mount and
 *   ignores transient `AbortError` rejections.
 * - As soon as smooth playback is confirmed (`currentTime > 0.02`), unlocks the global
 *   `canStartHeavyPreload` gate so frames, images, audio, globe data, and videos stream
 *   quietly in the background.
 * - Stage 2 ('bar'): Once the video ends (or immediately if muted autoplay is strictly blocked
 *   with `NotAllowedError` / media error), locks onto the exact high-res last-frame cover image
 *   (`preloader.webp`) and reveals the studio-matched navy → teal → champagne-gold loading bar.
 *   If assets already finished loading, the bar briskly sweeps 0% → 100% (~0.65s).
 * - Stage 3 ('splitting'): Splits the cover image into alternating vertical bars gliding up
 *   and down with precise opacity fade while the Hero animates into view underneath.
 */
export function Preloader() {
  const skipPreloader = useAppStore((s) => s.skipPreloader);
  const setPreloaded = useAppStore((s) => s.setPreloaded);
  const setCanStartHeavyPreload = useAppStore((s) => s.setCanStartHeavyPreload);
  const setLoadProgress = useAppStore((s) => s.setLoadProgress);

  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const sheenBurstRef = useRef<HTMLDivElement>(null);
  const baseStageRef = useRef<HTMLDivElement>(null);
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const seamRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isPortrait, setIsPortrait] = useState<boolean>(detectPortrait);
  const [reduceMotion, setReduceMotion] = useState<boolean>(detectReducedMotion);
  const [isDismissed, setIsDismissed] = useState<boolean>(() => skipPreloader);
  const [phase, setPhase] = useState<PreloaderPhase>(() =>
    detectReducedMotion() ? 'bar' : 'video'
  );
  const [isVideoVisible, setIsVideoVisible] = useState<boolean>(false);
  const [isCoverMounted, setIsCoverMounted] = useState<boolean>(() =>
    detectReducedMotion()
  );
  const [displayPct, setDisplayPct] = useState<number>(0);
  const [stageLabel, setStageLabel] = useState<string>('Preparing experience');

  // Authoritative refs used across video callbacks, preload runner & RAF ticker
  const realProgressRef = useRef<number>(0);
  const stageLabelRef = useRef<string>('Preparing experience');
  const assetsDoneRef = useRef<boolean>(false);
  const heavyPreloadStartedRef = useRef<boolean>(false);
  const videoPlaybackConfirmedRef = useRef<boolean>(false);
  const phaseRef = useRef<PreloaderPhase>(reduceMotion ? 'bar' : 'video');
  const barEnteredAtRef = useRef<number>(0);
  const revealTriggeredRef = useRef<boolean>(false);
  const isPortraitLockedRef = useRef<boolean>(isPortrait);

  const preloaderCfg = siteData?.preloader as
    | {
        loading_prefix?: string;
        desktop_video?: string;
        desktop_poster?: string;
        mobile_video?: string;
        mobile_poster?: string;
        min_duration_ms?: number;
        max_timeout_ms?: number;
      }
    | undefined;

  const companyName = siteData?.website_info?.company_name ?? 'Global Marine Supplies';
  const desktopVideo = preloaderCfg?.desktop_video ?? '/preloader/desktop/preloader.mp4';
  const desktopPoster = preloaderCfg?.desktop_poster ?? '/preloader/desktop/preloader.webp';
  const mobileVideo = preloaderCfg?.mobile_video ?? '/preloader/mobile/preloader.mp4';
  const mobilePoster = preloaderCfg?.mobile_poster ?? '/preloader/mobile/preloader.webp';
  const maxTimeoutMs = preloaderCfg?.max_timeout_ms ?? 22000;

  const videoUrl = isPortrait ? mobileVideo : desktopVideo;
  const posterUrl = isPortrait ? mobilePoster : desktopPoster;
  const barCount = isPortrait ? 5 : 6;
  const splitBars = useMemo(() => buildSplitBars(barCount), [barCount]);

  // Starts full-site preload and unlocks Hero / Sections / Audio once intro video is rolling (or blocked)
  const triggerHeavyPreload = useCallback(() => {
    if (heavyPreloadStartedRef.current) return;
    heavyPreloadStartedRef.current = true;
    setCanStartHeavyPreload(true);

    startFullSitePreload({
      isPortrait: isPortraitLockedRef.current,
      maxTimeoutMs,
      onProgress: (snapshot) => {
        realProgressRef.current = snapshot.progress;
        stageLabelRef.current = snapshot.stage;
        setLoadProgress(Math.round(snapshot.progress));
        if (snapshot.done) {
          assetsDoneRef.current = true;
          realProgressRef.current = 100;
          stageLabelRef.current = 'Ready';
        }
      },
    }).then(() => {
      assetsDoneRef.current = true;
      realProgressRef.current = 100;
      stageLabelRef.current = 'Ready';
      setLoadProgress(100);
    });
  }, [maxTimeoutMs, setCanStartHeavyPreload, setLoadProgress]);

  const enterBarStage = useCallback(() => {
    if (phaseRef.current !== 'video') return;
    phaseRef.current = 'bar';
    barEnteredAtRef.current = performance.now();
    setIsCoverMounted(true);
    setIsVideoVisible(false);
    setPhase('bar');
    triggerHeavyPreload();
  }, [triggerHeavyPreload]);

  // Keep orientation responsive only before playback starts, then lock during intro/reveal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqOrientation = window.matchMedia('(orientation: portrait)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncOrientation = () => {
      if (videoPlaybackConfirmedRef.current || phaseRef.current !== 'video') return;
      isPortraitLockedRef.current = mqOrientation.matches;
      setIsPortrait(mqOrientation.matches);
    };
    const syncMotion = () => setReduceMotion(mqMotion.matches);

    mqOrientation.addEventListener('change', syncOrientation);
    mqMotion.addEventListener('change', syncMotion);
    return () => {
      mqOrientation.removeEventListener('change', syncOrientation);
      mqMotion.removeEventListener('change', syncMotion);
    };
  }, []);

  // Immediate bypass when ?skipPreloader is present
  useEffect(() => {
    if (skipPreloader) {
      setCanStartHeavyPreload(true);
      if (!useAppStore.getState().isPreloaded) {
        setLoadProgress(100);
        setPreloaded(true);
      }
      setIsDismissed(true);
      startLenis();
    }
  }, [skipPreloader, setCanStartHeavyPreload, setLoadProgress, setPreloaded]);

  // Lock page scroll while preloader is active and restore cleanly on unmount
  useEffect(() => {
    if (skipPreloader || isDismissed) return;
    stopLenis();
    const prevOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevOverflow;
      document.body.style.overflow = prevBodyOverflow;
      startLenis();
    };
  }, [skipPreloader, isDismissed]);

  // Reduced motion: skip video stage immediately, mount cover + bar, and start loading
  useEffect(() => {
    if (skipPreloader || isDismissed || !reduceMotion) return;
    phaseRef.current = 'bar';
    barEnteredAtRef.current = performance.now();
    setIsCoverMounted(true);
    setPhase('bar');
    triggerHeavyPreload();
  }, [skipPreloader, isDismissed, reduceMotion, triggerHeavyPreload]);

  // Stage 1: Exclusive intro video controller (no manual .load(), ignores AbortError)
  useEffect(() => {
    if (skipPreloader || isDismissed || reduceMotion || phase !== 'video') return;

    const video = videoRef.current;
    if (!video) {
      enterBarStage();
      return;
    }

    let cancelled = false;
    let initialSafetyTimer: number | null = null;
    let finishSafetyTimer: number | null = null;

    // Set every iOS inline muted autoplay attribute directly on the DOM node
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = false;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('x5-playsinline', 'true');
    video.setAttribute('disableRemotePlayback', '');

    const markVideoPlaying = () => {
      if (cancelled || phaseRef.current !== 'video') return;
      if (!videoPlaybackConfirmedRef.current) {
        videoPlaybackConfirmedRef.current = true;
        setIsVideoVisible(true);
        if (initialSafetyTimer !== null) {
          window.clearTimeout(initialSafetyTimer);
          initialSafetyTimer = null;
        }
        // Video is now actively advancing smoothly — unlock quiet background site loading
        triggerHeavyPreload();
        // Safety cap just past the 5.04s video duration in case final frame hangs
        finishSafetyTimer = window.setTimeout(() => {
          if (!cancelled && phaseRef.current === 'video') {
            enterBarStage();
          }
        }, 7500);
      }
    };

    const handlePlaying = () => {
      if (video.currentTime > 0.01) {
        markVideoPlaying();
      } else {
        setIsVideoVisible(true);
      }
    };

    const handleTimeUpdate = () => {
      if (cancelled || phaseRef.current !== 'video') return;
      if (video.currentTime > 0.02) {
        markVideoPlaying();
      }
      // Lock cleanly onto the identical last-frame cover right before EOF to avoid black flash
      if (video.duration > 0 && video.currentTime >= video.duration - 0.06) {
        enterBarStage();
      }
    };

    const handleEnded = () => {
      if (!cancelled) enterBarStage();
    };

    const handleError = () => {
      if (!cancelled) enterBarStage();
    };

    video.addEventListener('playing', handlePlaying);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('error', handleError);

    // Generous safety cap only if zero playback ever starts (e.g., silent Low Power Mode / offline)
    initialSafetyTimer = window.setTimeout(() => {
      if (!cancelled && !videoPlaybackConfirmedRef.current && video.currentTime <= 0.02) {
        enterBarStage();
      }
    }, 6000);

    // Attempt playback cleanly WITHOUT calling video.load() so initial autoPlay fetch is never aborted
    try {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err: unknown) => {
          if (cancelled || phaseRef.current !== 'video') return;
          const errName = err instanceof DOMException ? err.name : '';
          // Transient browser interruption — let native autoPlay / buffering continue
          if (errName === 'AbortError') return;
          // Genuine autoplay policy denial or unsupported format — show cover & loading bar immediately
          if (errName === 'NotAllowedError' || errName === 'NotSupportedError') {
            enterBarStage();
          }
        });
      }
    } catch {
      enterBarStage();
    }

    return () => {
      cancelled = true;
      if (initialSafetyTimer !== null) window.clearTimeout(initialSafetyTimer);
      if (finishSafetyTimer !== null) window.clearTimeout(finishSafetyTimer);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleError);
    };
  }, [skipPreloader, isDismissed, reduceMotion, phase, videoUrl, enterBarStage, triggerHeavyPreload]);

  // Stage 2: Smooth loading bar entrance + dual-mode progress tracking / brisk 0→100% sweep
  useGSAP(
    () => {
      if (skipPreloader || isDismissed || phase !== 'bar') return;

      if (hudRef.current) {
        gsap.fromTo(
          hudRef.current,
          { autoAlpha: 0, y: 10 },
          { autoAlpha: 1, y: 0, duration: reduceMotion ? 0.2 : 0.36, ease: 'power3.out' }
        );
      }

      const barStartTime = barEnteredAtRef.current || performance.now();
      // Always give the bar a crisp brisk sweep (~650ms) even if assets finished during the video
      const minBriskSweepMs = reduceMotion ? 260 : 650;
      let visualPct = 0;
      let lastRenderedPct = -1;
      let lastStage = '';

      const onTick = () => {
        if (revealTriggeredRef.current) return;

        const barElapsed = performance.now() - barStartTime;
        const rawReal =
          assetsDoneRef.current || barElapsed >= maxTimeoutMs + 500
            ? 100
            : Math.min(99.2, realProgressRef.current);

        // Smooth brisk ceiling so even already-loaded sites animate cleanly 0% -> 100%
        const sweepCeiling = Math.min(100, (barElapsed / minBriskSweepMs) * 100);
        const targetPct = Math.min(rawReal, sweepCeiling);

        const easeFactor = targetPct >= 100 ? 0.28 : 0.16;
        visualPct += (targetPct - visualPct) * easeFactor;
        if (targetPct >= 100 && visualPct > 99.1) {
          visualPct = 100;
        }

        const scale = Math.max(0, Math.min(1, visualPct / 100));
        if (fillRef.current) {
          fillRef.current.style.transform = `scaleX(${scale.toFixed(4)})`;
        }
        if (tipRef.current) {
          tipRef.current.style.transform = `translate3d(${(scale * 100).toFixed(3)}%, 0, 0)`;
          tipRef.current.style.opacity = scale > 0.015 && scale < 0.998 ? '1' : '0';
        }

        const rounded = Math.min(100, Math.round(visualPct));
        if (rounded !== lastRenderedPct) {
          lastRenderedPct = rounded;
          setDisplayPct(rounded);
        }

        const currentStage = rounded >= 100 ? 'Ready' : stageLabelRef.current;
        if (currentStage !== lastStage) {
          lastStage = currentStage;
          setStageLabel(currentStage);
        }

        if (visualPct >= 100 && assetsDoneRef.current && barElapsed >= minBriskSweepMs) {
          revealTriggeredRef.current = true;
          gsap.ticker.remove(onTick);

          if (reduceMotion) {
            setPreloaded(true);
            gsap.to(rootRef.current, {
              autoAlpha: 0,
              duration: 0.4,
              ease: 'power2.out',
              onComplete: () => {
                startLenis();
                ScrollTrigger.refresh();
                setIsDismissed(true);
              },
            });
            return;
          }

          // Subtle completion gleam & clean bar exit, then trigger split-bar reveal
          const preSplitTl = gsap.timeline({
            onComplete: () => {
              phaseRef.current = 'splitting';
              setPhase('splitting');
            },
          });

          if (sheenBurstRef.current) {
            preSplitTl.fromTo(
              sheenBurstRef.current,
              { xPercent: -120, opacity: 0.85 },
              { xPercent: 180, opacity: 0, duration: 0.36, ease: 'power2.out' },
              0
            );
          }

          if (hudRef.current) {
            preSplitTl.to(
              hudRef.current,
              {
                autoAlpha: 0,
                y: 12,
                duration: 0.32,
                ease: 'power3.in',
              },
              0.08
            );
          }
        }
      };

      gsap.ticker.add(onTick);
      return () => {
        gsap.ticker.remove(onTick);
      };
    },
    { scope: rootRef, dependencies: [skipPreloader, isDismissed, phase, reduceMotion, maxTimeoutMs] }
  );

  // Stage 3: Alternating vertical split-bar curtain reveal synced with Hero entrance
  useGSAP(
    () => {
      if (phase !== 'splitting' || skipPreloader || isDismissed) return;

      const bars = barRefs.current.filter((el): el is HTMLDivElement => Boolean(el));
      const seams = seamRefs.current.filter((el): el is HTMLDivElement => Boolean(el));

      if (baseStageRef.current) {
        gsap.set(baseStageRef.current, { autoAlpha: 0 });
      }

      // Kick off Hero entrance right as the shutter bars unlock and part
      setPreloaded(true);

      const tl = gsap.timeline({
        onComplete: () => {
          document.documentElement.style.overflow = '';
          document.body.style.overflow = '';
          startLenis();
          ScrollTrigger.refresh();
          setIsDismissed(true);
        },
      });

      if (seams.length > 0) {
        tl.fromTo(
          seams,
          { opacity: 0, scaleY: 0.88 },
          {
            opacity: 0.65,
            scaleY: 1,
            duration: 0.22,
            ease: 'power2.out',
            transformOrigin: 'center center',
          },
          0
        );
        tl.to(
          seams,
          { opacity: 0, duration: 0.32, ease: 'power2.in' },
          0.18
        );
      }

      bars.forEach((bar, i) => {
        const spec = splitBars[i];
        const delay = 0.08 + spec.order * 0.052;
        tl.to(
          bar,
          {
            yPercent: spec.direction * 104,
            duration: 0.92,
            ease: 'power4.inOut',
          },
          delay
        );
        tl.to(
          bar,
          {
            opacity: 0.06,
            duration: 0.72,
            ease: 'power2.in',
          },
          delay + 0.22
        );
      });
    },
    { scope: rootRef, dependencies: [phase, skipPreloader, isDismissed, splitBars] }
  );

  if (skipPreloader || isDismissed) return null;

  return (
    <div
      ref={rootRef}
      data-nav-theme="light"
      role="status"
      aria-live="polite"
      aria-label={phase === 'bar' ? `${stageLabel} ${displayPct}%` : companyName}
      className="fixed inset-0 z-[90] overflow-hidden select-none"
    >
      {/* Solid Base Stage — studio gradient backdrop during video start, then exact last-frame cover */}
      <div
        ref={baseStageRef}
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(112deg, #B5C7D4 0%, #E7ECEF 48%, #F4E6D0 100%)',
        }}
      >
        {/* Last-frame studio cover image mounts once video finishes (or immediately on autoplay block) */}
        {isCoverMounted && (
          <img
            src={posterUrl}
            alt={companyName}
            decoding="sync"
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-center pointer-events-none"
          />
        )}

        {/* Exclusive intro medallion video (Stage 1 only — plays once from frame 0, no bar yet) */}
        {phase === 'video' && !reduceMotion && (
          <video
            ref={videoRef}
            key={videoUrl}
            src={videoUrl}
            muted
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            aria-hidden="true"
            className={`bg-ambient-video absolute inset-0 h-full w-full object-cover object-center pointer-events-none transition-opacity duration-200 ${
              isVideoVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>

      {/* Zero-Seam Split-Bar Curtain Slices (Stage 3) */}
      {phase === 'splitting' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {splitBars.map((bar, i) => (
            <div
              key={bar.index}
              ref={(el) => {
                barRefs.current[i] = el;
              }}
              style={{
                clipPath: `inset(0 ${bar.rightPct}% 0 ${bar.leftPct}%)`,
              }}
              className="absolute inset-0 will-change-[transform,opacity]"
            >
              <img
                src={posterUrl}
                alt=""
                decoding="sync"
                className="h-full w-full object-cover object-center"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    bar.direction === -1
                      ? 'linear-gradient(180deg, rgba(14,34,51,0) 65%, rgba(14,34,51,0.08) 100%)'
                      : 'linear-gradient(0deg, rgba(14,34,51,0) 65%, rgba(14,34,51,0.08) 100%)',
                }}
              />
            </div>
          ))}

          {splitBars.slice(1).map((bar, i) => (
            <div
              key={`seam-${bar.index}`}
              ref={(el) => {
                seamRefs.current[i] = el;
              }}
              style={{ left: `${bar.seamLeftPct}%` }}
              className="absolute inset-y-0 w-px -translate-x-1/2 opacity-0 bg-gradient-to-b from-transparent via-[#E5B53B]/90 to-transparent shadow-[0_0_12px_rgba(255,248,230,0.85)] will-change-[transform,opacity]"
            />
          ))}
        </div>
      )}

      {/* Studio-Matched Architectural Loading Bar — rendered ONLY in Stage 2 after video ends / is blocked */}
      {phase === 'bar' && (
        <div
          ref={hudRef}
          className={`pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 flex flex-col gap-3 opacity-0 ${
            isPortrait
              ? 'bottom-[14dvh] w-[min(300px,78vw)]'
              : 'bottom-[6.5dvh] sm:bottom-[7.5dvh] w-[min(420px,68vw)]'
          }`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-10 -inset-y-6 -z-10 opacity-70"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(240,244,246,0.58) 0%, rgba(240,244,246,0) 72%)',
            }}
          />

          <div className="flex items-baseline justify-between gap-4 px-0.5">
            <span className="font-sans text-[11px] font-medium uppercase tracking-[0.2em] text-[#142638]/75">
              {stageLabel}
            </span>
            <span className="font-sans text-[14px] font-semibold tracking-[0.04em] tabular-nums text-[#0E2233]">
              {displayPct}%
            </span>
          </div>

          <div className="relative h-[4px] w-full">
            <div className="relative h-full w-full overflow-hidden rounded-full bg-[#0E2233]/14 shadow-[inset_0_1px_1.5px_rgba(14,34,51,0.16),0_1px_0_rgba(255,255,255,0.75)]">
              <div
                ref={fillRef}
                style={{
                  transform: 'scaleX(0)',
                  background:
                    'linear-gradient(90deg, #0E3A6E 0%, #007DA8 46%, #00A9CE 76%, #D4A446 100%)',
                }}
                className="relative h-full w-full origin-left overflow-hidden rounded-full will-change-transform"
              >
                <div
                  aria-hidden="true"
                  className="preloader-shimmer absolute inset-y-0 w-[40%]"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.58) 50%, transparent 100%)',
                  }}
                />
                <div
                  ref={sheenBurstRef}
                  aria-hidden="true"
                  className="absolute inset-y-0 w-[45%] opacity-0"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 0%, rgba(255,244,210,0.95) 50%, transparent 100%)',
                  }}
                />
              </div>
            </div>

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            >
              <div
                ref={tipRef}
                style={{ transform: 'translate3d(0%, 0, 0)', opacity: 0 }}
                className="absolute inset-y-0 left-0 w-full will-change-transform"
              >
                <span className="absolute -left-[4px] top-1/2 block h-[8px] w-[8px] -translate-y-1/2 rounded-full bg-[#E8BD5A] shadow-[0_0_10px_2px_rgba(229,181,59,0.78),0_0_4px_rgba(255,255,255,0.95)]" />
              </div>
            </div>

            <div
              aria-hidden="true"
              className="pointer-events-none mt-2 flex items-center justify-between px-[1px]"
            >
              {[0, 25, 50, 75, 100].map((mark) => (
                <span
                  key={mark}
                  className={`w-px transition-colors duration-300 ${
                    mark === 0 || mark === 100 ? 'h-[6px]' : 'h-[4px]'
                  } ${
                    displayPct >= mark ? 'bg-[#0E3A6E]/55' : 'bg-[#0E2233]/18'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Preloader;
