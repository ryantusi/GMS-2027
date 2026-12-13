import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUp } from '@phosphor-icons/react';
import { gsap } from '../../lib/scroll';
import { scrollToTarget } from '../../lib/lenis';
import { OceanWaveCanvas } from '../../components/OceanWaveCanvas';
import siteData from '../../content/site.json';

/**
 * Section 11: Footer (Minimalist Interactive Ocean Band)
 * - Short, calm deep ocean-teal surface (`#005268` reference palette) crowned with a subtle
 *   undulating top wave crest transitioning seamlessly from the Contact section.
 * - Interactive silky water surface reacts smoothly to mouse touch and trails ripples behind
 *   pointer movement before settling calmly back to ambient swells.
 * - Left: Minimalist upward arrow button returning smoothly to the top of the page.
 * - Center: ISO certification & copyright line with clickable The Presence credit + interactive
 *   oxidized-copper 3D cube logo directly beneath.
 */
export function Footer() {
  const footerRef = useRef<HTMLElement>(null);
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const cubeWrapRef = useRef<HTMLSpanElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const footerCopy = siteData?.footer;

  const backToTopLabel =
    footerCopy?.back_to_top_label ??
    siteData?.navigation?.back_to_top_label ??
    'Back to top';

  const creatorCredit =
    footerCopy?.creator_credit ??
    'Site Designed & Developed with Precision by The Presence';
  const creatorUrl = footerCopy?.creator_url ?? 'https://thepresence.io/';
  const creatorLogo = footerCopy?.creator_logo ?? '/logos/TP-Logo.webp';

  const brandMatch = creatorCredit.match(/^(.*?)(\bThe Presence\b)(.*)$/i);
  const creditPrefix = brandMatch
    ? brandMatch[1]
    : 'Site Designed & Developed with Precision by ';
  const creditBrand = brandMatch ? brandMatch[2] : 'The Presence';
  const creditSuffix = brandMatch ? brandMatch[3] : '';

  const isReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const handleBrandPointerEnter = () => {
    if (isReducedMotion()) return;
    if (cubeWrapRef.current) {
      gsap.to(cubeWrapRef.current, {
        y: -2.5,
        scale: 1.1,
        transformPerspective: 420,
        duration: 0.35,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
    if (glowRef.current) {
      gsap.to(glowRef.current, {
        opacity: 1,
        scale: 1.12,
        duration: 0.35,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const handleBrandPointerMove = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType === 'touch' || isReducedMotion()) return;
    const anchor = anchorRef.current;
    const cube = cubeWrapRef.current;
    if (!anchor || !cube) return;

    const rect = anchor.getBoundingClientRect();
    const px = Math.min(Math.max((e.clientX - rect.left) / Math.max(rect.width, 1), 0), 1);
    const py = Math.min(Math.max((e.clientY - rect.top) / Math.max(rect.height, 1), 0), 1);

    const relX = px * 2 - 1;
    const relY = py * 2 - 1;

    gsap.to(cube, {
      rotateX: -relY * 9,
      rotateY: relX * 9,
      y: -2.5,
      scale: 1.12,
      transformPerspective: 420,
      duration: 0.32,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    if (glowRef.current) {
      gsap.to(glowRef.current, {
        x: relX * 2.5,
        y: relY * 2.5,
        opacity: 1,
        scale: 1.16,
        duration: 0.32,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const handleBrandPointerLeave = () => {
    if (cubeWrapRef.current) {
      gsap.to(cubeWrapRef.current, {
        rotateX: 0,
        rotateY: 0,
        y: 0,
        scale: 1,
        transformPerspective: 420,
        duration: 0.5,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    }
    if (glowRef.current) {
      gsap.to(glowRef.current, {
        x: 0,
        y: 0,
        opacity: 0,
        scale: 0.85,
        duration: 0.45,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  return (
    <footer
      ref={footerRef}
      id="footer"
      data-section="footer"
      data-nav-theme="dark"
      className="relative w-full min-h-[128px] md:min-h-[140px] overflow-hidden bg-[#005268] text-sea-salt select-none"
    >
      {/* Interactive Silky Ocean Wave Canvas + Undulating Top Crest */}
      <OceanWaveCanvas interactionRootRef={footerRef} />

      {/* Minimalist Foreground Content (pointer-events-none so hover ripples water everywhere) */}
      <div className="pointer-events-none relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-6 md:px-12 pt-9 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pb-[max(2.25rem,env(safe-area-inset-bottom))] md:pt-10 md:pb-9">
        <div className="flex flex-col sm:grid sm:grid-cols-[44px_1fr_44px] items-center gap-4 sm:gap-6">
          {/* Left: Minimalist Upward Arrow Back-to-Top Button */}
          <div className="flex items-center justify-center sm:justify-start">
            <button
              type="button"
              onClick={() => scrollToTarget(0)}
              aria-label={backToTopLabel}
              title={backToTopLabel}
              className="pointer-events-auto group flex h-11 w-11 items-center justify-center rounded-full border border-sea-salt/25 bg-sea-salt/[0.08] text-sea-salt/90 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-sonar-cyan/75 hover:bg-sea-salt/[0.15] hover:text-white cursor-pointer"
            >
              <ArrowUp
                size={16}
                weight="regular"
                className="transition-transform duration-300 ease-out group-hover:-translate-y-0.5"
              />
            </button>
          </div>

          {/* Center: Main Legal / ISO Line + Clickable The Presence Credit & Logo */}
          <div className="flex flex-col items-center text-center">
            <p className="font-sans text-[13px] md:text-[14px] leading-relaxed tracking-[0.01em] text-sea-salt/90">
              An ISO Certified &amp; Verified Company.{' '}
              <span className="font-semibold text-white">
                GMS Shipchandlers LLC
              </span>{' '}
              © All Rights Reserved.
            </p>

            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1 font-sans text-[11px] font-normal tracking-[0.035em] text-sea-salt/50">
              <span>{creditPrefix.trimEnd()}</span>
              <a
                ref={anchorRef}
                href={creatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="The Presence — visit agency website"
                onPointerEnter={handleBrandPointerEnter}
                onPointerMove={handleBrandPointerMove}
                onPointerLeave={handleBrandPointerLeave}
                className="pointer-events-auto group/tp relative inline-flex items-center gap-1.5 rounded-sm px-1 py-0.5 text-sea-salt/75 transition-colors duration-300 ease-out hover:text-[#F4B183] focus-visible:text-[#F4B183] focus-visible:outline-2 focus-visible:outline-[#F28D35] focus-visible:outline-offset-2 cursor-pointer"
              >
                <span className="relative font-medium tracking-[0.04em] whitespace-nowrap">
                  {creditBrand}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -bottom-[2px] h-px origin-left scale-x-0 bg-[linear-gradient(90deg,#A64B24_0%,#F28D35_55%,#FFB86C_100%)] transition-transform duration-300 ease-out group-hover/tp:scale-x-100 group-focus-visible/tp:scale-x-100"
                  />
                </span>

                <span
                  ref={cubeWrapRef}
                  aria-hidden="true"
                  style={{ transformStyle: 'preserve-3d' }}
                  className="relative inline-flex h-[22px] w-[22px] sm:h-[24px] sm:w-[24px] shrink-0 items-center justify-center will-change-transform"
                >
                  <span
                    ref={glowRef}
                    className="pointer-events-none absolute -inset-2 rounded-full opacity-0 bg-[radial-gradient(circle,rgba(242,141,53,0.48)_0%,rgba(196,99,49,0.28)_44%,transparent_72%)] blur-[3px]"
                  />
                  <img
                    src={creatorLogo}
                    alt=""
                    draggable={false}
                    className="relative z-10 h-full w-full object-contain brightness-110 contrast-105 transition-[filter] duration-300 ease-out group-hover/tp:brightness-125 group-hover/tp:drop-shadow-[0_3px_10px_rgba(242,141,53,0.58)] group-focus-visible/tp:brightness-125 group-focus-visible/tp:drop-shadow-[0_3px_10px_rgba(242,141,53,0.58)]"
                  />
                </span>

                {/* Compact Bottom Studio Tooltip */}
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-1/2 top-full z-20 mt-1.5 max-w-[90vw] -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-md border border-[#C46331]/45 bg-[#081420]/92 px-2.5 py-1 font-sans text-[10.5px] font-medium tracking-[0.03em] text-[#F6EAE0] opacity-0 backdrop-blur-md shadow-[0_10px_24px_-6px_rgba(4,12,20,0.75),0_0_14px_-4px_rgba(242,141,53,0.28)] transition-all duration-200 ease-out group-hover/tp:translate-y-0 group-hover/tp:opacity-100 group-focus-visible/tp:translate-y-0 group-focus-visible/tp:opacity-100"
                >
                  The Presence - A Signature Studio
                </span>
              </a>
              {creditSuffix && <span>{creditSuffix}</span>}
            </p>
          </div>

          {/* Right Optical Balance Spacer so Center Copy Remains Truly Centered */}
          <div aria-hidden="true" className="hidden sm:block" />
        </div>
      </div>
    </footer>
  );
}

export default Footer;
