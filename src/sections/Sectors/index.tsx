import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { gsap, ScrollTrigger, useGSAP, MOTION } from '../../lib/scroll';
import { useAppStore } from '../../lib/store';
import sectorsData from '../../content/sectors.json';

interface SectorEntry {
  id: string;
  sector: string;
  numericTarget: number;
  suffix: string;
  subtypes: string[];
}

function parseSectorCount(raw: string, explicitSuffix?: string): { num: number; suffix: string } {
  const digits = parseInt(raw.replace(/[^0-9]/g, ''), 10);
  const hasPlus = raw.includes('+') || explicitSuffix === '+';
  return {
    num: Number.isNaN(digits) ? 0 : digits,
    suffix: hasPlus ? '+' : explicitSuffix ?? '',
  };
}

interface SectorTiltCardProps {
  item: SectorEntry;
  idx: number;
  isHovered: boolean;
  isSelected: boolean;
  isDimmed: boolean;
  isClickable: boolean;
  onHoverChange: (idx: number | null) => void;
  onSelect: (idx: number) => void;
  cardRefs: MutableRefObject<(HTMLDivElement | null)[]>;
  countSpanRefs: MutableRefObject<(HTMLSpanElement | null)[]>;
  maxTilt?: number;
}

/**
 * Interactive Dark Frosted Glass Sector Card with 3D Pointer Hover Tilt:
 * - Outer slot (`cardRefs`) handles GSAP scroll entrance cleanly and provides `perspective: 1200px`
 * - Inner `tiltRef` handles 3D pointer rotation, aqua specular glare, and hover lift without conflict
 * - Top-aligned internal flow ensures the count, sector title, and horizontal divider line sit
 *   at the exact same vertical elevation across all 4 cards.
 */
function SectorTiltCard({
  item,
  idx,
  isHovered,
  isSelected,
  isDimmed,
  isClickable,
  onHoverChange,
  onSelect,
  cardRefs,
  countSpanRefs,
  maxTilt = 4.5,
}: SectorTiltCardProps) {
  const tiltRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  const restShadow =
    '0 14px 32px -12px rgba(4, 12, 20, 0.65), 0 4px 12px -4px rgba(4, 12, 20, 0.45)';

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const el = tiltRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const px = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    const py = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

    const relX = px * 2 - 1;
    const relY = py * 2 - 1;

    const rotateX = -relY * maxTilt;
    const rotateY = relX * maxTilt;
    const shadowX = -relX * 12;
    const shadowY = 22 - relY * 8;

    gsap.to(el, {
      rotateX,
      rotateY,
      scale: 1.016,
      y: -4,
      duration: 0.35,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    el.style.boxShadow = `${shadowX.toFixed(1)}px ${shadowY.toFixed(1)}px 44px -10px rgba(4, 12, 20, 0.85), 0 0 26px -8px rgba(3, 197, 236, 0.24)`;

    if (glareRef.current) {
      glareRef.current.style.background = `radial-gradient(340px circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(3, 197, 236, 0.2), rgba(255, 255, 255, 0.06) 44%, transparent 72%)`;
      gsap.to(glareRef.current, {
        autoAlpha: 1,
        duration: 0.25,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const handlePointerLeave = () => {
    onHoverChange(null);
    const el = tiltRef.current;
    if (el) {
      gsap.to(el, {
        rotateX: 0,
        rotateY: 0,
        scale: 1,
        y: 0,
        duration: 0.55,
        ease: 'power3.out',
        overwrite: 'auto',
      });
      el.style.boxShadow = restShadow;
    }

    if (glareRef.current) {
      gsap.to(glareRef.current, {
        autoAlpha: 0,
        duration: 0.4,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  return (
    <div
      ref={(el) => {
        cardRefs.current[idx] = el;
      }}
      style={{ perspective: '1200px' }}
      className={`pointer-events-auto relative h-full transition-opacity duration-300 ${
        isDimmed ? 'opacity-70' : 'opacity-100'
      }`}
    >
      <div
        ref={tiltRef}
        tabIndex={0}
        role={isClickable ? 'button' : 'group'}
        aria-pressed={isClickable ? isSelected : undefined}
        aria-label={`${item.sector}: ${item.numericTarget.toLocaleString('en-US')}${item.suffix}`}
        data-cursor="sector"
        data-cursor-label={item.sector}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') onHoverChange(idx);
        }}
        onFocus={() => onHoverChange(idx)}
        onBlur={handlePointerLeave}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={() => {
          if (isClickable) onSelect(idx);
        }}
        onKeyDown={(e) => {
          if (isClickable && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelect(idx);
          }
        }}
        style={{ boxShadow: restShadow, transformStyle: 'preserve-3d' }}
        className={`group relative flex h-full flex-col overflow-hidden rounded-2xl border p-4 backdrop-blur-[1.5px] transition-colors duration-300 outline-none will-change-transform focus-visible:ring-2 focus-visible:ring-sonar-cyan lg:p-5 ${
          isClickable ? 'cursor-pointer ' : ''
        }${
          isSelected
            ? 'border-sonar-cyan/80 bg-night-port/72'
            : isHovered
              ? 'border-sonar-cyan/65 bg-night-port/42'
              : 'border-sea-salt/18 bg-night-port/26'
        }`}
      >
        {/* Dynamic Aqua Pointer Glare Overlay */}
        <div
          ref={glareRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 rounded-2xl opacity-0"
        />

        {/* Top-Aligned Counter + Title + Hairline Rule (aligned horizontally across all 4 cards) */}
        <div className="relative z-20">
          <div className="font-display text-3xl leading-none tracking-[-0.02em] text-sea-salt tabular-nums lg:text-[2.35rem]">
            <span
              ref={(el) => {
                countSpanRefs.current[idx] = el;
              }}
            >
              {item.numericTarget.toLocaleString('en-US')}
            </span>
            {item.suffix && (
              <span className="text-sonar-cyan">{item.suffix}</span>
            )}
          </div>

          <h3 className="mt-2 font-sans text-[15px] font-semibold leading-snug tracking-[-0.01em] text-sea-salt md:min-h-[2.75em] lg:text-base">
            {item.sector}
          </h3>

          <div
            aria-hidden="true"
            className={`my-3 h-px w-full transition-colors duration-300 ${
              isHovered ? 'bg-sonar-cyan/40' : 'bg-sea-salt/15'
            }`}
          />

          <ul className="grid grid-cols-2 gap-x-2.5 xl:gap-x-3.5 gap-y-1.5">
            {item.subtypes.map((subtype) => (
              <li
                key={subtype}
                className="min-w-0 flex items-start gap-1.5 font-sans text-[10.5px] xl:text-[11.5px] leading-snug text-sea-salt/88 drop-shadow-[0_1px_4px_rgba(4,12,20,0.55)]"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sonar-cyan"
                />
                <span className="min-w-0">{subtype}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * Section 8: Sectors
 * - Cinema-first golden-hour fleet panorama powered by `/sectors/Sectors1.mp4`.
 * - Centered header lockup over the sunset sky with a subtle top atmospheric dark gradient scrim.
 * - Unobstructed center horizon showing all four ships directly in the video loop.
 * - Four dark frosted glass cards positioned cleanly over the deep lower ocean water beneath each vessel,
 *   featuring 3D pointer hover tilt, aqua-blue hover accents, aligned horizontal dividers,
 *   and always-visible dot-separated subtypes.
 */
export function Sectors() {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoWrapRef = useRef<HTMLDivElement>(null);
  const goldenWarmOverlayRef = useRef<HTMLDivElement>(null);
  const mobileTrackRef = useRef<HTMLDivElement>(null);

  const countSpanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const mobileCountSpanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const startCardCounterRef = useRef<((idx: number) => void) | null>(null);
  const mobileActiveIdxRef = useRef(0);
  const isMobileSectionVisibleRef = useRef(false);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mobileActiveIdx, setMobileActiveIdx] = useState(0);
  const [tabletActiveIdx, setTabletActiveIdx] = useState<number | null>(null);
  const [viewportMode, setViewportMode] = useState<'mobile' | 'tablet' | 'desktop'>('desktop');

  const canStartHeavyPreload = useAppStore((s) => s.canStartHeavyPreload);
  const sectionCopy = sectorsData?.section;
  const videoSrc = sectionCopy?.background_video ?? '/sectors/Sectors1.mp4';

  // Detect mobile (< 768px), tablet/iPad (768px–1023px or touch tablet), vs desktop (>= 1024px mouse)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const coarseTouchMq = window.matchMedia('(hover: none) and (pointer: coarse)');
    const updateViewportMode = () => {
      const w = window.innerWidth;
      if (w < 768) {
        setViewportMode('mobile');
      } else if (w < 1024 || coarseTouchMq.matches) {
        setViewportMode('tablet');
      } else {
        setViewportMode('desktop');
      }
    };
    updateViewportMode();
    window.addEventListener('resize', updateViewportMode);
    coarseTouchMq.addEventListener('change', updateViewportMode);
    return () => {
      window.removeEventListener('resize', updateViewportMode);
      coarseTouchMq.removeEventListener('change', updateViewportMode);
    };
  }, []);

  // Trigger mobile card's 2-second counter as soon as it snaps into view while section is active
  useEffect(() => {
    mobileActiveIdxRef.current = mobileActiveIdx;
    if (viewportMode === 'mobile' && isMobileSectionVisibleRef.current) {
      startCardCounterRef.current?.(mobileActiveIdx);
    }
  }, [mobileActiveIdx, viewportMode]);

  const sectors: SectorEntry[] = useMemo(() => {
    const raw = sectorsData?.sectors_served ?? [];
    return raw.map((item) => {
      const parsed = parseSectorCount(
        item.data,
        (item as { suffix?: string }).suffix
      );
      return {
        id:
          (item as { id?: string }).id ??
          item.sector.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        sector: item.sector,
        numericTarget: parsed.num,
        suffix: parsed.suffix,
        subtypes: (item as { subtypes?: string[] }).subtypes ?? [],
      };
    });
  }, []);

  // Pause background sea video when off-screen or tab is hidden; retry on first touch if deferred by iOS
  useEffect(() => {
    const section = sectionRef.current;
    const video = videoRef.current;
    if (!section || !video) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let inView = false;

    const tryPlay = () => {
      if (
        prefersReducedMotion ||
        !canStartHeavyPreload ||
        !inView ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          window.addEventListener('touchstart', tryPlay, { once: true, passive: true });
          window.addEventListener('pointerdown', tryPlay, { once: true, passive: true });
        });
      }
    };

    const syncPlayback = () => {
      if (prefersReducedMotion || !canStartHeavyPreload) {
        video.pause();
        return;
      }
      if (inView && document.visibilityState === 'visible') {
        tryPlay();
      } else {
        video.pause();
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        inView = entry.isIntersecting;
        syncPlayback();
      },
      { threshold: 0.08 }
    );
    io.observe(section);

    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', syncPlayback);
      window.removeEventListener('touchstart', tryPlay);
      window.removeEventListener('pointerdown', tryPlay);
    };
  }, [canStartHeavyPreload]);

  // Track active card on mobile horizontal scroll snap (by closest card center)
  const handleMobileScroll = () => {
    const track = mobileTrackRef.current;
    if (!track) return;
    const trackCenter = track.scrollLeft + track.clientWidth / 2;
    let closestIdx = 0;
    let closestDist = Infinity;
    for (let i = 0; i < track.children.length; i++) {
      const child = track.children[i] as HTMLElement;
      const childCenter = child.offsetLeft + child.clientWidth / 2;
      const dist = Math.abs(childCenter - trackCenter);
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    }
    setMobileActiveIdx(Math.max(0, Math.min(sectors.length - 1, closestIdx)));
  };

  // Horizontal video object-position per card for mobile & tablet/iPad views (desktop stays centered)
  const SECTOR_VIDEO_POSITIONS = [
    'object-[0%_50%]',   // 1st card: Left
    'object-[40%_50%]',  // 2nd card: Center-left
    'object-[67%_50%]',  // 3rd card: Center-right
    'object-[100%_50%]', // 4th card: Right
  ] as const;

  const getSectorVideoPositionClass = (idx: number | null): string => {
    if (idx !== null && SECTOR_VIDEO_POSITIONS[idx]) {
      return SECTOR_VIDEO_POSITIONS[idx];
    }
    return 'object-[50%_50%]';
  };

  const videoPositionClass =
    viewportMode === 'mobile'
      ? getSectorVideoPositionClass(mobileActiveIdx)
      : viewportMode === 'tablet'
        ? getSectorVideoPositionClass(tabletActiveIdx)
        : 'object-[50%_50%]';

  // GSAP Pinned Scroll Choreography (optical drift, per-card arrival & automatic 2s counters)
  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;

      const mm = gsap.matchMedia();

      mm.add(
        {
          canAnimate: '(prefers-reduced-motion: no-preference)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { reduceMotion } = context.conditions ?? {};

          if (reduceMotion) {
            cardRefs.current.forEach((card) => {
              if (card) gsap.set(card, { opacity: 1, y: 0 });
            });
            sectors.forEach((s, idx) => {
              const formatted = s.numericTarget.toLocaleString('en-US');
              const desktopSpan = countSpanRefs.current[idx];
              const mobileSpan = mobileCountSpanRefs.current[idx];
              if (desktopSpan) desktopSpan.textContent = formatted;
              if (mobileSpan) mobileSpan.textContent = formatted;
            });
            return;
          }

          const countProxies = sectors.map(() => ({ val: 0 }));
          const cardCountersStarted = sectors.map(() => false);
          const cardCounterTweens: (gsap.core.Tween | null)[] = sectors.map(() => null);

          const setCounterTexts = () => {
            sectors.forEach((_, idx) => {
              const desktopSpan = countSpanRefs.current[idx];
              const mobileSpan = mobileCountSpanRefs.current[idx];
              if (desktopSpan) desktopSpan.textContent = '0';
              if (mobileSpan) mobileSpan.textContent = '0';
            });
          };

          const killCounterTweens = () => {
            cardCounterTweens.forEach((t, idx) => {
              t?.kill();
              cardCounterTweens[idx] = null;
            });
          };

          const startCardCounter = (idx: number) => {
            const sector = sectors[idx];
            if (!sector || cardCountersStarted[idx]) return;
            cardCountersStarted[idx] = true;
            cardCounterTweens[idx]?.kill();

            const proxy = countProxies[idx];
            proxy.val = 0;
            cardCounterTweens[idx] = gsap.to(proxy, {
              val: sector.numericTarget,
              duration: 2,
              ease: 'power2.out',
              overwrite: true,
              onUpdate: () => {
                const formatted = Math.round(proxy.val).toLocaleString('en-US');
                const desktopSpan = countSpanRefs.current[idx];
                const mobileSpan = mobileCountSpanRefs.current[idx];
                if (desktopSpan) desktopSpan.textContent = formatted;
                if (mobileSpan) mobileSpan.textContent = formatted;
              },
            });
          };

          startCardCounterRef.current = startCardCounter;

          const resetCounters = () => {
            let anyStarted = false;
            for (let i = 0; i < cardCountersStarted.length; i++) {
              if (cardCountersStarted[i]) {
                anyStarted = true;
                cardCountersStarted[i] = false;
              }
            }
            if (!anyStarted) return;
            killCounterTweens();
            countProxies.forEach((p) => {
              p.val = 0;
            });
            setCounterTexts();
          };

          setCounterTexts();

          cardRefs.current.forEach((card) => {
            if (card) gsap.set(card, { opacity: 0, y: 24 });
          });

          const tl = gsap.timeline({
            defaults: { ease: 'none' },
            onUpdate: () => {
              if (window.innerWidth >= 768) {
                const currentTime = tl.time();
                sectors.forEach((_, idx) => {
                  // Trigger each card's 2-second counter right as that card finishes appearing
                  if (currentTime >= 4 + idx * 11 + 13.5) {
                    startCardCounter(idx);
                  }
                });
              }
            },
            scrollTrigger: {
              trigger: section,
              start: 'top top',
              end: () => (window.innerWidth >= 1024 ? '+=135%' : '+=90%'),
              pin: true,
              scrub: MOTION.scrub,
              invalidateOnRefresh: true,
              onEnter: () => {
                isMobileSectionVisibleRef.current = true;
                useAppStore.getState().setNavTheme('dark');
                useAppStore.getState().setBottomTheme('dark');
                if (window.innerWidth < 768) {
                  startCardCounter(mobileActiveIdxRef.current);
                }
              },
              onEnterBack: () => {
                isMobileSectionVisibleRef.current = true;
                useAppStore.getState().setNavTheme('dark');
                useAppStore.getState().setBottomTheme('dark');
                if (window.innerWidth < 768) {
                  startCardCounter(mobileActiveIdxRef.current);
                } else {
                  sectors.forEach((_, idx) => startCardCounter(idx));
                }
              },
              onLeaveBack: () => {
                useAppStore.getState().setNavTheme('light');
                useAppStore.getState().setBottomTheme('light');
              },
              onUpdate: (self) => {
                if (self.progress < 0.96) {
                  useAppStore.getState().setNavTheme('dark');
                  useAppStore.getState().setBottomTheme('dark');
                } else {
                  useAppStore.getState().setNavTheme('light');
                  useAppStore.getState().setBottomTheme('light');
                }

                if (window.innerWidth < 768 && self.isActive) {
                  isMobileSectionVisibleRef.current = true;
                  startCardCounter(mobileActiveIdxRef.current);
                }
              },
            },
          });

          // Switch navbar contrast cleanly as #sectors enters navbar band; trigger visible mobile card counter
          ScrollTrigger.create({
            trigger: section,
            start: 'top 60px',
            onEnter: () => {
              isMobileSectionVisibleRef.current = true;
              useAppStore.getState().setNavTheme('dark');
              useAppStore.getState().setBottomTheme('dark');
              if (window.innerWidth < 768) {
                startCardCounter(mobileActiveIdxRef.current);
              }
            },
            onLeaveBack: () => {
              useAppStore.getState().setNavTheme('light');
              useAppStore.getState().setBottomTheme('light');
            },
          });

          ScrollTrigger.create({
            trigger: section,
            start: 'top 98%',
            onLeaveBack: () => {
              isMobileSectionVisibleRef.current = false;
              resetCounters();
            },
          });

          // 0–100%: Gentle optical drift on video layer
          if (videoWrapRef.current) {
            tl.fromTo(
              videoWrapRef.current,
              { scale: 1.035 },
              { scale: 1.0, duration: 100, ease: 'none' },
              0
            );
          }

          // 4–51%: Lower-ocean frosted cards reveal left-to-right (each counter triggers once its card is full)
          sectors.forEach((_, idx) => {
            const startAt = 4 + idx * 11;
            const card = cardRefs.current[idx];

            if (card) {
              tl.to(
                card,
                {
                  opacity: 1,
                  y: 0,
                  duration: 14,
                  ease: 'power2.out',
                },
                startAt
              );
            }
          });

          // 55–95%: Golden-hour ambient glow deepens subtly
          if (goldenWarmOverlayRef.current) {
            tl.fromTo(
              goldenWarmOverlayRef.current,
              { opacity: 0 },
              { opacity: 0.28, duration: 40, ease: 'sine.inOut' },
              55
            );
          }

          return () => {
            startCardCounterRef.current = null;
            killCounterTweens();
          };
        }
      );
    },
    { scope: sectionRef, dependencies: [sectors] }
  );

  return (
    <section
      ref={sectionRef}
      id="sectors"
      data-section="sectors"
      data-nav-theme="dark"
      aria-label={sectionCopy?.heading ?? 'Sectors We Serve'}
      className="relative h-[100dvh] w-full overflow-hidden bg-night-port text-sea-salt select-none"
    >
      {/* Background Golden-Hour Fleet Panorama Video (`public/sectors/Sectors1.mp4`) */}
      <div
        ref={videoWrapRef}
        className="pointer-events-none absolute inset-0 z-0 will-change-transform"
      >
        <video
          ref={videoRef}
          src={canStartHeavyPreload ? videoSrc : undefined}
          autoPlay={canStartHeavyPreload}
          muted
          loop
          playsInline
          disablePictureInPicture
          preload={canStartHeavyPreload ? 'auto' : 'none'}
          aria-hidden="true"
          className={`bg-ambient-video h-full w-full object-cover transition-[object-position] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${videoPositionClass}`}
        />

        {/* Subtle Top Dark Atmospheric Scrim for Header Readability over Sunset Sky */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[38%]"
          style={{
            background:
              'linear-gradient(to bottom, rgba(8, 20, 32, 0.72) 0%, rgba(8, 20, 32, 0.36) 55%, rgba(8, 20, 32, 0) 100%)',
          }}
        />

        {/* Subtle Bottom Water Scrim Supporting Lower Frosted Cards */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[42%]"
          style={{
            background:
              'linear-gradient(to top, rgba(8, 20, 32, 0.42) 0%, rgba(8, 20, 32, 0.16) 55%, rgba(8, 20, 32, 0) 100%)',
          }}
        />
      </div>

      {/* 60–90% Deepening Golden-Hour Warmth Overlay */}
      <div
        ref={goldenWarmOverlayRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 opacity-0"
        style={{
          background:
            'radial-gradient(90% 65% at 50% 55%, rgba(233, 199, 154, 0.45) 0%, rgba(192, 138, 62, 0.28) 54%, rgba(8, 20, 32, 0.16) 100%)',
        }}
      />

      {/* Centered Header Lockup Over Upper Sky */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl flex-col items-center px-6 pt-20 text-center sm:px-10 sm:pt-24">
        <h2 className="font-display text-3xl font-normal leading-[1.08] tracking-[-0.02em] text-sea-salt drop-shadow-[0_2px_18px_rgba(8,20,32,0.45)] sm:text-4xl lg:text-[2.75rem]">
          {sectionCopy?.heading ?? 'Sectors We Serve'}
        </h2>
        <p className="mt-2.5 max-w-2xl md:max-w-3xl lg:max-w-4xl font-sans text-sm leading-relaxed text-sea-salt/85 drop-shadow-[0_1px_10px_rgba(8,20,32,0.5)] sm:text-[15px]">
          {sectionCopy?.subtitle ??
            'From high-capacity commercial fleets and major cruise liners to hard-working tug boats and specialized naval vessels; we cater complete ship supplies and services across every major maritime sector. Backed by extensive global experience to ensure prompt, compliant, and seamless support for every vessel that calls at port.'}
        </p>
      </header>

      {/* DESKTOP & IPAD PORTRAIT Dark Frosted Glass Cards Over Lower Ocean Band (2x2 on md, 4-col on lg+) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 hidden md:block lg:bottom-8">
        <div className="mx-auto grid w-full max-w-[1440px] grid-cols-2 lg:grid-cols-4 items-stretch gap-3.5 px-6 sm:px-8 md:px-10 lg:gap-5 lg:px-12">
          {sectors.map((item, idx) => {
            const isSelected = viewportMode === 'tablet' && tabletActiveIdx === idx;
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

            return (
              <SectorTiltCard
                key={item.id}
                item={item}
                idx={idx}
                isHovered={hoveredIdx === idx}
                isSelected={isSelected}
                isDimmed={isDimmed}
                isClickable={viewportMode === 'tablet'}
                onHoverChange={setHoveredIdx}
                onSelect={(selectedIdx) => {
                  if (viewportMode === 'tablet') {
                    setTabletActiveIdx(selectedIdx);
                  }
                }}
                cardRefs={cardRefs}
                countSpanRefs={countSpanRefs}
              />
            );
          })}
        </div>
      </div>

      {/* MOBILE Horizontally Swipeable Dark Frosted Glass Cards Over Lower Ocean Band (< md) */}
      <div className="absolute inset-x-0 bottom-3 z-20 md:hidden">
        <div
          ref={mobileTrackRef}
          data-lenis-prevent
          onScroll={handleMobileScroll}
          className="no-scrollbar flex w-full snap-x snap-mandatory items-stretch gap-3 overflow-x-auto px-6 pb-2"
        >
          {sectors.map((item, idx) => {
            const isFocused = idx === mobileActiveIdx;

            return (
              <div
                key={item.id}
                onClick={() => {
                  const track = mobileTrackRef.current;
                  if (track) {
                    const cardEl = track.children[idx] as HTMLElement | undefined;
                    if (cardEl) {
                      track.scrollTo({
                        left: Math.max(0, cardEl.offsetLeft - (track.clientWidth - cardEl.clientWidth) / 2),
                        behavior: 'smooth',
                      });
                    }
                  }
                  setMobileActiveIdx(idx);
                }}
                className={`flex w-[78vw] max-w-[320px] shrink-0 snap-center flex-col rounded-2xl border p-4 backdrop-blur-[1.5px] transition-all duration-300 cursor-pointer ${
                  isFocused
                    ? 'border-sonar-cyan/60 bg-night-port/40 shadow-[0_16px_34px_-12px_rgba(4,12,20,0.6)] opacity-100'
                    : 'border-sea-salt/18 bg-night-port/26 opacity-85'
                }`}
              >
                <div className="font-display text-3xl leading-none tracking-[-0.02em] text-sea-salt tabular-nums">
                  <span
                    ref={(el) => {
                      mobileCountSpanRefs.current[idx] = el;
                    }}
                  >
                    {item.numericTarget.toLocaleString('en-US')}
                  </span>
                  {item.suffix && (
                    <span className="text-sonar-cyan">{item.suffix}</span>
                  )}
                </div>

                <h3 className="mt-2 font-sans text-[15px] font-semibold leading-snug tracking-[-0.01em] text-sea-salt">
                  {item.sector}
                </h3>

                <div
                  aria-hidden="true"
                  className="my-3 h-px w-full bg-sea-salt/15"
                />

                <ul className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
                  {item.subtypes.map((subtype) => (
                    <li
                      key={subtype}
                      className="min-w-0 flex items-start gap-1.5 font-sans text-[11px] leading-snug text-sea-salt/88 drop-shadow-[0_1px_4px_rgba(4,12,20,0.55)]"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sonar-cyan"
                      />
                      <span className="min-w-0">{subtype}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Accessible Tappable Mobile Carousel Dots (44px hitbox) */}
        <div className="mt-1 flex justify-center gap-0.5" role="tablist" aria-label="Vessel sectors">
          {sectors.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={idx === mobileActiveIdx}
              aria-label={`View ${item.sector}`}
              onClick={() => {
                const track = mobileTrackRef.current;
                if (!track) return;
                const cardEl = track.children[idx] as HTMLElement | undefined;
                if (cardEl) {
                  track.scrollTo({
                    left: Math.max(0, cardEl.offsetLeft - (track.clientWidth - cardEl.clientWidth) / 2),
                    behavior: 'smooth',
                  });
                }
                setMobileActiveIdx(idx);
              }}
              className="flex min-h-[44px] min-w-[40px] items-center justify-center cursor-pointer"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === mobileActiveIdx
                    ? 'w-5 bg-sonar-cyan'
                    : 'w-2 bg-sea-salt/35'
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default Sectors;
