import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowRight,
  CurrencyCircleDollar,
  GlobeHemisphereWest,
  Headset,
  Info,
  ShieldCheck,
} from '@phosphor-icons/react';
import { gsap, useGSAP, MOTION } from '../../lib/scroll';
import { scrollToTarget } from '../../lib/lenis';
import { useAppStore } from '../../lib/store';
import whyData from '../../content/why.json';

type CardVariant = 'light' | 'dark' | 'blue';
type CardSpan = 'long' | 'short';

interface WhyItem {
  id: string;
  variant: CardVariant;
  span: CardSpan;
  video: string;
  href: string;
  feature: string;
  description: string;
}

const FLIP_HOLD_SECONDS = 15;

function renderFrontIcon(id: string) {
  switch (id) {
    case 'quality':
      return <ShieldCheck size={26} weight="regular" />;
    case 'availability':
      return <Headset size={26} weight="regular" />;
    case 'pricing':
      return <CurrencyCircleDollar size={26} weight="regular" />;
    case 'network':
      return <GlobeHemisphereWest size={26} weight="regular" />;
    default:
      return <ShieldCheck size={26} weight="regular" />;
  }
}

interface WhyFlipTiltCardProps {
  item: WhyItem;
  isFlipped: boolean;
  onToggleFlip: () => void;
  onFlipToFront: () => void;
  className?: string;
  maxTilt?: number;
}

/**
 * Interactive 3D Flip + 3D Hover Tilt Card:
 * - Outer slot provides clean CSS `perspective: 1200px` (never rotated or overflow-clipped)
 * - Middle `tiltRef` handles Hero bento-style pointer 3D tilt, subtle hover lift, and cursor glare
 * - Inner `flipRef` rotates `rotateY: 0 <-> 180deg` on click with `preserve-3d`
 * - Front (`rotateY(0deg) translateZ(1px)`): full-bleed native looping MP4 background, black bottom-to-top
 *   gradient scrim, and bottom-aligned white icon above the card title (no border)
 * - Back (`rotateY(180deg) translateZ(1px)`): full description, "Learn More" CTA, and timed progress bar
 */
function WhyFlipTiltCard({
  item,
  isFlipped,
  onToggleFlip,
  onFlipToFront,
  className = '',
  maxTilt = 4,
}: WhyFlipTiltCardProps) {
  const cardSlotRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<HTMLDivElement>(null);
  const frontFaceRef = useRef<HTMLDivElement>(null);
  const backFaceRef = useRef<HTMLDivElement>(null);
  const frontGlareRef = useRef<HTMLDivElement>(null);
  const backGlareRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressBarRef = useRef<HTMLSpanElement>(null);
  const progressTweenRef = useRef<gsap.core.Tween | null>(null);
  const onFlipToFrontRef = useRef(onFlipToFront);
  onFlipToFrontRef.current = onFlipToFront;

  const [isInViewport, setIsInViewport] = useState(false);
  const canStartHeavyPreload = useAppStore((s) => s.canStartHeavyPreload);

  const isDarkVariant = item.variant === 'dark' || item.variant === 'blue';

  const frontRestShadow =
    '0 20px 40px -12px rgba(0, 0, 0, 0.26), 0 6px 16px -4px rgba(0, 0, 0, 0.14)';

  const backRestShadow = isDarkVariant
    ? '0 20px 40px -12px rgba(8, 20, 32, 0.28), 0 6px 16px -4px rgba(8, 20, 32, 0.16)'
    : '0 20px 40px -12px rgba(8, 20, 32, 0.12), 0 6px 16px -4px rgba(14, 34, 51, 0.06)';

  const backSurfaceClasses =
    item.variant === 'dark'
      ? 'bg-night-port text-sea-salt border border-white/10'
      : item.variant === 'blue'
        ? 'bg-[#0B4168] text-sea-salt border border-white/12'
        : 'bg-white text-deep-hull border border-deep-hull/10';

  // Observe card viewport visibility so offscreen background videos pause cleanly
  useEffect(() => {
    const el = cardSlotRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsInViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsInViewport(entry.isIntersecting);
        }
      },
      { rootMargin: '140px 0px', threshold: 0.05 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Play/pause ambient video cleanly based on viewport visibility and card flip state; retry on first touch for iOS
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || !canStartHeavyPreload || !isInViewport || isFlipped) {
      video.pause();
      return;
    }

    const tryPlay = () => {
      if (!canStartHeavyPreload || !isInViewport || isFlipped) return;
      video.playbackRate = 1.0;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          window.addEventListener('touchstart', tryPlay, { once: true, passive: true });
          window.addEventListener('pointerdown', tryPlay, { once: true, passive: true });
        });
      }
    };

    tryPlay();

    return () => {
      window.removeEventListener('touchstart', tryPlay);
      window.removeEventListener('pointerdown', tryPlay);
    };
  }, [isInViewport, isFlipped, canStartHeavyPreload]);

  // Smooth 3D flip animation driven strictly by `rotateY` inside outer `perspective: 1200px`
  useGSAP(
    () => {
      const stage = flipRef.current;
      if (!stage) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        gsap.set(stage, {
          rotateY: isFlipped ? 180 : 0,
        });
        return;
      }

      gsap.to(stage, {
        rotateY: isFlipped ? 180 : 0,
        duration: 0.72,
        ease: 'power3.inOut',
        overwrite: 'auto',
      });
    },
    { scope: tiltRef, dependencies: [isFlipped] }
  );

  // Timed progress bar on back face: fills across FLIP_HOLD_SECONDS then flips card to front
  useEffect(() => {
    progressTweenRef.current?.kill();
    const bar = progressBarRef.current;

    if (!isFlipped) {
      if (bar) {
        gsap.set(bar, { scaleX: 0, transformOrigin: 'left center' });
      }
      return;
    }

    if (bar) {
      gsap.set(bar, { scaleX: 0, transformOrigin: 'left center' });
      progressTweenRef.current = gsap.to(bar, {
        scaleX: 1,
        duration: FLIP_HOLD_SECONDS,
        ease: 'none',
        onComplete: () => {
          onFlipToFrontRef.current();
        },
      });
    } else {
      const timer = window.setTimeout(() => {
        onFlipToFrontRef.current();
      }, FLIP_HOLD_SECONDS * 1000);
      return () => window.clearTimeout(timer);
    }

    return () => {
      progressTweenRef.current?.kill();
    };
  }, [isFlipped]);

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
    const shadowX = -relX * 14;
    const shadowY = 24 - relY * 10;

    gsap.to(el, {
      rotateX,
      rotateY,
      scale: 1.014,
      y: -4,
      duration: 0.35,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    const activeShadow =
      isFlipped && !isDarkVariant
        ? `${shadowX.toFixed(1)}px ${shadowY.toFixed(1)}px 48px -10px rgba(8, 20, 32, 0.22), 0 12px 24px -6px rgba(14, 34, 51, 0.11)`
        : `${shadowX.toFixed(1)}px ${shadowY.toFixed(1)}px 48px -10px rgba(8, 20, 32, 0.42), 0 12px 24px -6px rgba(8, 20, 32, 0.24)`;

    const activeFace = isFlipped ? backFaceRef.current : frontFaceRef.current;
    if (activeFace) {
      activeFace.style.boxShadow = activeShadow;
    }

    const pctX = (isFlipped ? 1 - px : px) * 100;
    const pctY = py * 100;
    const activeGlare = isFlipped ? backGlareRef.current : frontGlareRef.current;

    if (activeGlare) {
      activeGlare.style.background = !isFlipped
        ? `radial-gradient(420px circle at ${pctX.toFixed(1)}% ${pctY.toFixed(1)}%, rgba(255, 255, 255, 0.24), rgba(255, 255, 255, 0.08) 42%, transparent 72%)`
        : !isDarkVariant
          ? `radial-gradient(420px circle at ${pctX.toFixed(1)}% ${pctY.toFixed(1)}%, rgba(255, 255, 255, 0.9), rgba(224, 242, 254, 0.24) 42%, transparent 72%)`
          : `radial-gradient(420px circle at ${pctX.toFixed(1)}% ${pctY.toFixed(1)}%, rgba(3, 197, 236, 0.22), rgba(255, 255, 255, 0.1) 42%, transparent 72%)`;
      gsap.to(activeGlare, {
        autoAlpha: 1,
        duration: 0.25,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const handlePointerLeave = () => {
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
    }
    if (frontFaceRef.current) frontFaceRef.current.style.boxShadow = frontRestShadow;
    if (backFaceRef.current) backFaceRef.current.style.boxShadow = backRestShadow;

    [frontGlareRef.current, backGlareRef.current].forEach((glareEl) => {
      if (glareEl) {
        gsap.to(glareEl, {
          autoAlpha: 0,
          duration: 0.4,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      }
    });
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggleFlip();
    }
  };

  return (
    <div
      ref={cardSlotRef}
      style={{ perspective: '1200px' }}
      className={`why-card relative h-[222px] sm:h-[224px] lg:h-[220px] xl:h-[225px] ${className}`}
    >
      {/* Hover 3D Tilt Wrapper (no overflow-hidden so preserve-3d stays intact) */}
      <div
        ref={tiltRef}
        role="button"
        tabIndex={0}
        aria-pressed={isFlipped}
        aria-label={`${item.feature}. ${isFlipped ? 'Click to flip card back' : 'Click to read details'}`}
        data-cursor="view"
        onClick={onToggleFlip}
        onKeyDown={handleKeyDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={{ transformStyle: 'preserve-3d' }}
        className="group relative h-full w-full rounded-3xl cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sonar-cyan focus-visible:ring-offset-2 will-change-transform"
      >
        {/* Inner 3D Flipping Stage */}
        <div
          ref={flipRef}
          style={{ transformStyle: 'preserve-3d' }}
          className="relative h-full w-full will-change-transform"
        >
          {/* Front Face: Native Looping Background Video + Black Bottom-Top Gradient + White Icon & Title */}
          <div
            ref={frontFaceRef}
            style={{
              transform: 'rotateY(0deg) translateZ(1px)',
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              boxShadow: frontRestShadow,
            }}
            className={`absolute inset-0 overflow-hidden rounded-3xl p-6 md:p-7 flex flex-col justify-end bg-black text-sea-salt ${
              isFlipped ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            {/* Background Ambient Video Layer (isolated WebKit mask forces rounded-3xl clipping inside preserve-3d) */}
            <div
              aria-hidden="true"
              style={{
                WebkitMaskImage: '-webkit-radial-gradient(white, black)',
                transform: 'translateZ(0)',
              }}
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"
            >
              <video
                ref={videoRef}
                src={canStartHeavyPreload ? item.video : undefined}
                autoPlay={canStartHeavyPreload}
                loop
                muted
                playsInline
                preload={canStartHeavyPreload ? 'auto' : 'none'}
                disablePictureInPicture
                aria-hidden="true"
                className="bg-ambient-video pointer-events-none h-full w-full rounded-3xl object-cover scale-[1.01] transition-transform duration-500 ease-out group-hover:scale-[1.04]"
              />
            </div>

            {/* Bottom-to-Top Black Gradient Scrim for Title Contrast */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 rounded-3xl bg-gradient-to-t from-black/90 via-black/45 to-black/10"
            />

            {/* Touch Discovery Info Cue (shown on coarse-pointer / hoverless devices) */}
            <span
              aria-hidden="true"
              className="hidden [@media(hover:none)]:flex h-7 w-7 items-center justify-center absolute top-4 right-4 z-20 rounded-full border border-white/25 bg-black/45 text-sea-salt/90 backdrop-blur-sm"
            >
              <Info size={15} weight="bold" />
            </span>

            {/* Bottom-Aligned White Icon & Card Title */}
            <div className="relative z-20 flex flex-col items-start gap-2.5">
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]"
              >
                {renderFrontIcon(item.id)}
              </span>
              <h3 className="font-display text-[length:clamp(1.25rem,1.75vw,1.6rem)] font-normal tracking-[-0.015em] leading-snug text-balance text-sea-salt drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                {item.feature}
              </h3>
            </div>

            {/* Cursor-Tracking Hover Glare */}
            <div
              ref={frontGlareRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-30 opacity-0 mix-blend-soft-light"
            />
          </div>

          {/* Back Face: Full Description + Learn More Button */}
          <div
            ref={backFaceRef}
            style={{
              transform: 'rotateY(180deg) translateZ(1px)',
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              boxShadow: backRestShadow,
            }}
            className={`absolute inset-0 overflow-hidden rounded-3xl p-4 sm:p-5 md:p-6 flex flex-col justify-between gap-2 ${backSurfaceClasses} ${
              isFlipped ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <p
              className={`font-sans text-[12px] sm:text-[13px] lg:text-[13.5px] xl:text-[14px] leading-snug sm:leading-[1.45] ${
                isDarkVariant ? 'text-sea-salt/85' : 'text-deep-hull/80'
              }`}
            >
              {item.description}
            </p>

            <div className="flex items-center justify-between gap-4 pt-1">
              <a
                href={item.href}
                tabIndex={isFlipped ? 0 : -1}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  scrollToTarget(item.href);
                }}
                className={`group/btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 font-sans text-xs font-semibold tracking-wide transition-all duration-200 whitespace-nowrap shrink-0 ${
                  isDarkVariant
                    ? 'bg-sea-salt text-deep-hull hover:bg-sonar-cyan hover:text-night-port shadow-sm'
                    : 'bg-deep-hull text-sea-salt hover:bg-signal-blue shadow-sm'
                }`}
              >
                <span>Learn More</span>
                <ArrowRight
                  size={14}
                  weight="bold"
                  className="transition-transform duration-200 group-hover/btn:translate-x-0.5"
                />
              </a>

              {/* Timed progress bar matching Stores section on the bottom right */}
              <span
                aria-hidden="true"
                className={`relative h-[2px] w-24 shrink-0 overflow-hidden rounded-full ${
                  isDarkVariant ? 'bg-sea-salt/15' : 'bg-deep-hull/12'
                }`}
              >
                <span
                  ref={progressBarRef}
                  className={`block h-full w-full origin-left ${
                    isDarkVariant ? 'bg-sonar-cyan' : 'bg-signal-blue'
                  }`}
                />
              </span>
            </div>

            <div
              ref={backGlareRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 opacity-0 mix-blend-soft-light"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Section 7: Why Choose Us
 * - Uniform Sea Salt (`--sea-salt`) single-frame showcase (`min-h-[100dvh]`, `data-nav-theme="light"`).
 * - Mirrored diagonal 4-card bento grid (7/5 top row + 5/7 bottom row) fitting completely in one viewport:
 *   - Front face: ambient looping video with dark loop fade + bottom-to-top gradient scrim + bottom heading (no icons)
 *   - Hover: accelerates video playback speed by 50% (1.5x) alongside Bento-style 3D perspective tilt, shadow lift, and glare
 *   - Click toggles smooth 3D card flip (`rotateY: 180deg`) to reveal description + "Learn More" button
 *   - Click again flips smoothly back to front
 */
export function WhyUs() {
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [flippedMap, setFlippedMap] = useState<Record<string, boolean>>({});

  const sectionCopy = whyData?.section;
  const items = (whyData?.why_choose_us ?? []) as WhyItem[];

  const toggleCardFlip = (id: string) => {
    setFlippedMap((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const flipCardToFront = useCallback((id: string) => {
    setFlippedMap((prev) => {
      if (!prev[id]) return prev;
      return {
        ...prev,
        [id]: false,
      };
    });
  }, []);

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
          const cards = gridRef.current?.querySelectorAll<HTMLElement>('.why-card');

          if (reduceMotion) {
            if (headerRef.current) gsap.set(headerRef.current, { autoAlpha: 1, y: 0 });
            if (cards?.length) gsap.set(cards, { autoAlpha: 1, y: 0 });
            return;
          }

          if (headerRef.current) {
            gsap.fromTo(
              headerRef.current,
              { y: 20, autoAlpha: 0 },
              {
                y: 0,
                autoAlpha: 1,
                duration: MOTION.durBase,
                ease: MOTION.easeOut,
                scrollTrigger: {
                  trigger: section,
                  start: 'top 80%',
                  once: true,
                },
              }
            );
          }

          if (cards && cards.length > 0) {
            gsap.fromTo(
              cards,
              { y: 24, autoAlpha: 0 },
              {
                y: 0,
                autoAlpha: 1,
                duration: MOTION.durBase,
                ease: MOTION.easeOut,
                stagger: 0.08,
                clearProps: 'transform,opacity,visibility',
                scrollTrigger: {
                  trigger: gridRef.current,
                  start: 'top 82%',
                  once: true,
                },
              }
            );
          }
        }
      );

      return () => mm.revert();
    },
    { scope: sectionRef }
  );

  const getSpanClasses = (span: CardSpan) =>
    span === 'long' ? 'lg:col-span-7' : 'lg:col-span-5';

  return (
    <section
      ref={sectionRef}
      id="why-us"
      data-section="why-us"
      data-nav-theme="light"
      aria-label={sectionCopy?.heading ?? 'Why Choose Us?'}
      className="relative w-full bg-sea-mist text-deep-hull pb-12 sm:pb-14 lg:pb-16 overflow-hidden"
    >
      <div className="min-h-[100dvh] w-full flex items-center pt-20 pb-8 md:pt-[84px] md:pb-10">
        <div className="mx-auto w-full max-w-7xl px-6 sm:px-10 md:px-12 lg:px-16">
          {/* Centered Header Lockup */}
          <div
            ref={headerRef}
            className="mx-auto max-w-5xl text-center"
          >
            <h2 className="font-display text-[length:clamp(1.8rem,3vw,2.6rem)] font-normal tracking-[-0.02em] text-deep-hull leading-[1.1] text-balance">
              {sectionCopy?.heading}
            </h2>
            {sectionCopy?.subtitle && (
              <p className="mt-2.5 mx-auto max-w-3xl font-sans text-sm md:text-[15px] text-deep-hull/75 leading-relaxed">
                {sectionCopy.subtitle}
              </p>
            )}
          </div>

          {/* Mirrored Diagonal 4-Card 3D Flip Bento Grid fitting cleanly in one viewport */}
          <div
            ref={gridRef}
            className="mt-6 md:mt-7 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 xl:gap-5"
          >
            {items.map((item) => (
              <WhyFlipTiltCard
                key={item.id}
                item={item}
                isFlipped={Boolean(flippedMap[item.id])}
                onToggleFlip={() => toggleCardFlip(item.id)}
                onFlipToFront={() => flipCardToFront(item.id)}
                maxTilt={4}
                className={getSpanClasses(item.span)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export default WhyUs;
