import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  SpeakerHigh,
  SpeakerSlash,
  List,
  X,
  PhoneCall,
  GlobeHemisphereWest,
  CaretDown,
} from '@phosphor-icons/react';
import { gsap, ScrollTrigger, useGSAP, MOTION } from '../../lib/scroll';
import {
  getLenis,
  scrollToTarget,
  scrollToLocations,
  scrollToServices,
  stopLenis,
  startLenis,
} from '../../lib/lenis';
import { useAppStore } from '../../lib/store';
import siteData from '../../content/site.json';
import storesData from '../../content/stores.json';
import servicesData from '../../content/services.json';

// SVG paths for the mobile menu wave reveal (MorphSVG: flat at bottom -> rising wave -> full screen)
const WAVE_FLAT_BOTTOM = 'M 0 100 Q 50 100 100 100 L 100 100 L 0 100 Z';
const WAVE_CREST = 'M 0 55 Q 50 20 100 55 L 100 100 L 0 100 Z';
const WAVE_FULL = 'M 0 0 Q 50 0 100 0 L 100 100 L 0 100 Z';

/**
 * Global Navbar (DESIGN.md G1):
 * - Slim bar (72px desktop, 64px mobile): logo left, section links centre, audio toggle + "Request a quote" right.
 * - 2px full-width scroll progress line along bottom edge in Sonar Cyan, eased so it glides.
 * - Hidden while inside the Hero (`isHeroPinned`). When the Hero ends, the glass bar fades in around the docked logo;
 *   links, toggle, and button follow with a 0.05s stagger; progress line appears.
 * - Active state: hides on scroll down, returns on scroll up.
 * - 2px Sonar Cyan active indicator slides above the active link.
 * - Audio toggle: session-persisted on/off state, accessible label, default on.
 * - Mobile: full-screen Sea Salt overlay revealed by an SVG wave rising from the bottom (MorphSVG: flat -> wave -> full),
 *   links set large in Gambetta, focus trap, closes on Escape.
 */
export function Navbar() {
  const headerRef = useRef<HTMLElement>(null);
  const bgLayerRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const navContainerRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const ctaRef = useRef<HTMLAnchorElement>(null);

  const mobileOverlayRef = useRef<HTMLDivElement>(null);
  const mobileWavePathRef = useRef<SVGPathElement>(null);
  const mobileContentRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const navTheme = useAppStore((s) => s.navTheme);
  const activeSection = useAppStore((s) => s.activeSection);
  const scrollProgress = useAppStore((s) => s.scrollProgress);
  const isAudioEnabled = useAppStore((s) => s.isAudioEnabled);
  const toggleAudio = useAppStore((s) => s.toggleAudio);
  const isHeroPinned = useAppStore((s) => s.isHeroPinned);
  const isMobileMenuOpen = useAppStore((s) => s.isMobileMenuOpen);
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);
  const setActiveDialog = useAppStore((s) => s.setActiveDialog);
  const setSelectedStoreFilter = useAppStore((s) => s.setSelectedStoreFilter);
  const setSelectedServiceFilter = useAppStore((s) => s.setSelectedServiceFilter);

  const [isHiddenOnScroll, setIsHiddenOnScroll] = useState(false);
  const [isStoresDropdownOpen, setIsStoresDropdownOpen] = useState(false);
  const [isMobileStoresExpanded, setIsMobileStoresExpanded] = useState(false);
  const [isServicesDropdownOpen, setIsServicesDropdownOpen] = useState(false);
  const [isMobileServicesExpanded, setIsMobileServicesExpanded] = useState(false);
  const lastScrollYRef = useRef(0);
  const hasFormedOnceRef = useRef(false);
  const storesCloseTimerRef = useRef<number | null>(null);
  const servicesCloseTimerRef = useRef<number | null>(null);

  const isDark = navTheme === 'dark';
  const companyName = siteData?.website_info?.company_name ?? '';
  const navConfig = siteData?.navigation;
  const links = navConfig?.links ?? [];
  const storeItems = useMemo(
    () =>
      (storesData?.ship_supplies ?? []).map((item) => ({
        id:
          (item as { id?: string }).id ??
          item.store_name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: item.store_name,
      })),
    []
  );
  const serviceItems = useMemo(
    () =>
      (servicesData?.ship_services?.items ?? []).map((item, idx) => ({
        id: item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: item.name,
        index: idx,
      })),
    []
  );

  // Smooth gliding progress bar via gsap.quickTo
  const progressQuickToRef = useRef<gsap.QuickToFunc | null>(null);

  useGSAP(
    () => {
      if (!progressBarRef.current) return;
      progressQuickToRef.current = gsap.quickTo(progressBarRef.current, 'scaleX', {
        duration: 0.35,
        ease: 'power2.out',
      });
    },
    { scope: headerRef }
  );

  useEffect(() => {
    progressQuickToRef.current?.(scrollProgress);
  }, [scrollProgress]);

  // Listen to Lenis scroll direction to hide on scroll down and return on scroll up (after Hero)
  useEffect(() => {
    const lenis = getLenis();
    if (!lenis) return;

    const handleScroll = (e: { scroll: number; direction: number }) => {
      const currentY = e.scroll;
      const delta = currentY - lastScrollYRef.current;
      lastScrollYRef.current = currentY;

      if (useAppStore.getState().isHeroPinned || useAppStore.getState().isMobileMenuOpen) {
        setIsHiddenOnScroll(false);
        return;
      }

      if (delta > 6 && currentY > 180) {
        setIsHiddenOnScroll(true);
      } else if (delta < -4) {
        setIsHiddenOnScroll(false);
      }
    };

    lenis.on('scroll', handleScroll);
    return () => {
      lenis.off('scroll', handleScroll);
    };
  }, []);

  // Bar formation animation when leaving Hero (and hide when re-entering Hero)
  useGSAP(
    () => {
      const header = headerRef.current;
      const bgLayer = bgLayerRef.current;
      if (!header || !bgLayer) return;

      const staggerItems = header.querySelectorAll('[data-nav-stagger]');
      const progressTrack = header.querySelector('[data-nav-progress]');
      const logoSlot = document.getElementById('navbar-logo-slot');

      const mm = gsap.matchMedia();

      mm.add(
        {
          canAnimate: '(prefers-reduced-motion: no-preference)',
          reduceMotion: '(prefers-reduced-motion: reduce)',
        },
        (context) => {
          const { reduceMotion } = context.conditions ?? {};

          if (logoSlot) {
            gsap.set(logoSlot, { autoAlpha: 1 });
          }

          // Nav links and buttons are visible from the start
          gsap.set(staggerItems, { autoAlpha: 1, y: 0 });

          if (isHeroPinned) {
            if (progressTrack) {
              gsap.to(progressTrack, {
                autoAlpha: 0,
                duration: reduceMotion ? 0 : MOTION.durFast,
              });
            }
          } else {
            hasFormedOnceRef.current = true;
            gsap.to(bgLayer, {
              autoAlpha: 1,
              duration: reduceMotion ? 0 : MOTION.durBase,
              ease: MOTION.easeOut,
            });
            if (progressTrack) {
              gsap.to(progressTrack, {
                autoAlpha: 1,
                duration: reduceMotion ? 0 : MOTION.durFast,
              });
            }
          }
        }
      );

      return () => mm.revert();
    },
    { scope: headerRef, dependencies: [isHeroPinned] }
  );

  // Hide on scroll down / return on scroll up
  useGSAP(
    () => {
      if (!headerRef.current) return;
      const shouldHide =
        !isHeroPinned &&
        isHiddenOnScroll &&
        !isMobileMenuOpen &&
        !isStoresDropdownOpen &&
        !isServicesDropdownOpen;
      if (shouldHide) {
        setIsStoresDropdownOpen(false);
        setIsServicesDropdownOpen(false);
      }
      gsap.to(headerRef.current, {
        yPercent: shouldHide ? -100 : 0,
        duration: 0.35,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    },
    {
      scope: headerRef,
      dependencies: [
        isHiddenOnScroll,
        isHeroPinned,
        isMobileMenuOpen,
        isStoresDropdownOpen,
        isServicesDropdownOpen,
      ],
    }
  );

  // Slide 2px active indicator between section links
  const updateIndicator = useCallback(() => {
    const navEl = navContainerRef.current;
    const indicatorEl = indicatorRef.current;
    if (!navEl || !indicatorEl) return;

    // Map "memberships" -> "about" and "sectors" -> "why-us" so the indicator stays aligned with primary nav links
    const normalizedId =
      activeSection === 'memberships'
        ? 'about'
        : activeSection === 'sectors'
          ? 'why-us'
          : activeSection;

    const targetLink = linkRefs.current[normalizedId];
    if (!targetLink || isHeroPinned) {
      gsap.to(indicatorEl, { autoAlpha: 0, duration: MOTION.durFast });
      return;
    }

    const navRect = navEl.getBoundingClientRect();
    const linkRect = targetLink.getBoundingClientRect();
    const left = linkRect.left - navRect.left;

    gsap.to(indicatorEl, {
      x: left,
      width: linkRect.width,
      autoAlpha: 1,
      duration: 0.35,
      ease: MOTION.easeOut,
    });
  }, [activeSection, isHeroPinned]);

  useEffect(() => {
    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [updateIndicator]);

  // Primary CTA button magnetic lean (up to 6px toward the cursor per DESIGN.md G2)
  useGSAP(
    () => {
      const btn = ctaRef.current;
      if (!btn) return;

      const mm = gsap.matchMedia();
      mm.add('(pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
        const xTo = gsap.quickTo(btn, 'x', { duration: 0.25, ease: 'power3.out' });
        const yTo = gsap.quickTo(btn, 'y', { duration: 0.25, ease: 'power3.out' });

        const onMove = (e: MouseEvent) => {
          const rect = btn.getBoundingClientRect();
          const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
          const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
          xTo(gsap.utils.clamp(-6, 6, relX * 6));
          yTo(gsap.utils.clamp(-6, 6, relY * 6));
        };

        const onLeave = () => {
          xTo(0);
          yTo(0);
        };

        btn.addEventListener('mousemove', onMove);
        btn.addEventListener('mouseleave', onLeave);
        return () => {
          btn.removeEventListener('mousemove', onMove);
          btn.removeEventListener('mouseleave', onLeave);
        };
      });

      return () => mm.revert();
    },
    { scope: headerRef }
  );

  // Mobile Menu MorphSVG wave transition + focus trap + Escape key
  useGSAP(
    () => {
      const overlay = mobileOverlayRef.current;
      const wavePath = mobileWavePathRef.current;
      const content = mobileContentRef.current;
      if (!overlay || !wavePath || !content) return;

      const linksEls = content.querySelectorAll('[data-mobile-link]');

      if (isMobileMenuOpen) {
        stopLenis();
        gsap.set(overlay, { autoAlpha: 1, pointerEvents: 'auto' });
        gsap.set(wavePath, { attr: { d: WAVE_FLAT_BOTTOM } });

        const tl = gsap.timeline();
        tl.to(wavePath, {
          morphSVG: WAVE_CREST,
          duration: 0.32,
          ease: 'power2.in',
        })
          .to(wavePath, {
            morphSVG: WAVE_FULL,
            duration: 0.42,
            ease: MOTION.easeOut,
          })
          .fromTo(
            linksEls,
            { y: 28, autoAlpha: 0 },
            {
              y: 0,
              autoAlpha: 1,
              duration: 0.45,
              stagger: 0.06,
              ease: MOTION.easeOut,
            },
            '-=0.25'
          );
      } else {
        startLenis();
        const tl = gsap.timeline({
          onComplete: () => {
            gsap.set(overlay, { autoAlpha: 0, pointerEvents: 'none' });
          },
        });
        tl.to(linksEls, {
          y: 16,
          autoAlpha: 0,
          duration: 0.2,
          ease: 'power2.in',
        })
          .to(wavePath, {
            morphSVG: WAVE_CREST,
            duration: 0.25,
            ease: 'power2.in',
          })
          .to(wavePath, {
            morphSVG: WAVE_FLAT_BOTTOM,
            duration: 0.3,
            ease: 'power3.out',
          });
      }
    },
    { dependencies: [isMobileMenuOpen] }
  );

  // Mobile menu focus trap & Escape listener
  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileMenuOpen(false);
        menuBtnRef.current?.focus();
        return;
      }

      if (e.key === 'Tab' && mobileOverlayRef.current) {
        const focusable = mobileOverlayRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen, setMobileMenuOpen]);

  // Collapse mobile drawers & clear hover close timers on cleanup
  useEffect(() => {
    if (!isMobileMenuOpen) {
      setIsMobileStoresExpanded(false);
      setIsMobileServicesExpanded(false);
    }
  }, [isMobileMenuOpen]);

  useEffect(() => {
    return () => {
      if (storesCloseTimerRef.current !== null) {
        window.clearTimeout(storesCloseTimerRef.current);
      }
      if (servicesCloseTimerRef.current !== null) {
        window.clearTimeout(servicesCloseTimerRef.current);
      }
    };
  }, []);

  const openStoresDropdown = () => {
    if (storesCloseTimerRef.current !== null) {
      window.clearTimeout(storesCloseTimerRef.current);
      storesCloseTimerRef.current = null;
    }
    if (servicesCloseTimerRef.current !== null) {
      window.clearTimeout(servicesCloseTimerRef.current);
      servicesCloseTimerRef.current = null;
    }
    setIsServicesDropdownOpen(false);
    setIsStoresDropdownOpen(true);
  };

  const scheduleCloseStoresDropdown = () => {
    if (storesCloseTimerRef.current !== null) {
      window.clearTimeout(storesCloseTimerRef.current);
    }
    storesCloseTimerRef.current = window.setTimeout(() => {
      setIsStoresDropdownOpen(false);
      storesCloseTimerRef.current = null;
    }, 120);
  };

  const openServicesDropdown = () => {
    if (servicesCloseTimerRef.current !== null) {
      window.clearTimeout(servicesCloseTimerRef.current);
      servicesCloseTimerRef.current = null;
    }
    if (storesCloseTimerRef.current !== null) {
      window.clearTimeout(storesCloseTimerRef.current);
      storesCloseTimerRef.current = null;
    }
    setIsStoresDropdownOpen(false);
    setIsServicesDropdownOpen(true);
  };

  const scheduleCloseServicesDropdown = () => {
    if (servicesCloseTimerRef.current !== null) {
      window.clearTimeout(servicesCloseTimerRef.current);
    }
    servicesCloseTimerRef.current = window.setTimeout(() => {
      setIsServicesDropdownOpen(false);
      servicesCloseTimerRef.current = null;
    }, 120);
  };

  useEffect(() => {
    if (!isStoresDropdownOpen && !isServicesDropdownOpen) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(e.target as Node)
      ) {
        setIsStoresDropdownOpen(false);
        setIsServicesDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
    };
  }, [isStoresDropdownOpen, isServicesDropdownOpen]);

  const handleNavClick = (sectionId: string) => {
    const offset = window.innerWidth >= 1024 ? -72 : -64;

    const executeScroll = () => {
      if (sectionId === 'hero') {
        scrollToTarget(0, { offset: 0 });
        return;
      }

      if (sectionId === 'about') {
        const heroEl = document.getElementById('hero');
        const heroTrigger = heroEl
          ? ScrollTrigger.getAll().find((st) => st.trigger === heroEl && st.vars.pin)
          : null;

        if (heroTrigger) {
          const targetY = heroTrigger.start + (heroTrigger.end - heroTrigger.start) * 0.663;
          scrollToTarget(targetY, { offset: 0 });
          return;
        }
      }

      if (sectionId === 'services') {
        scrollToServices(0.99);
        return;
      }

      if (sectionId === 'network') {
        scrollToLocations();
        return;
      }

      if (sectionId === 'stores' || sectionId === 'why-us' || sectionId === 'contact') {
        scrollToTarget(`#${sectionId}`, { offset: 0 });
        return;
      }

      scrollToTarget(`#${sectionId}`, { offset });
    };

    setIsStoresDropdownOpen(false);
    setIsServicesDropdownOpen(false);

    if (isMobileMenuOpen) {
      setMobileMenuOpen(false);
      window.setTimeout(executeScroll, 320);
    } else {
      executeScroll();
    }
  };

  const handleStoreSelect = (storeId: string) => {
    setSelectedStoreFilter(storeId);
    handleNavClick('stores');
  };

  const handleServiceSelect = (serviceName: string, index: number) => {
    setSelectedServiceFilter(serviceName);
    setIsStoresDropdownOpen(false);
    setIsServicesDropdownOpen(false);

    const targetProgress =
      window.innerWidth >= 1024
        ? Math.min(0.99, (80 + index * 2.1 + 2.0) / 100)
        : 0.99;

    if (isMobileMenuOpen) {
      setMobileMenuOpen(false);
      window.setTimeout(() => {
        scrollToServices(targetProgress);
      }, 320);
    } else {
      scrollToServices(targetProgress);
    }
  };

  const handleOpenDirectory = () => {
    if (isMobileMenuOpen) {
      setMobileMenuOpen(false);
      window.setTimeout(() => {
        setActiveDialog('directory');
      }, 280);
    } else {
      setActiveDialog('directory');
    }
  };

  return (
    <>
      <header
        ref={headerRef}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`fixed top-0 inset-x-0 z-40 h-[calc(4rem+env(safe-area-inset-top))] lg:h-[calc(72px+env(safe-area-inset-top))] transition-colors duration-300 pointer-events-auto ${
          isDark ? 'text-sea-salt' : 'text-deep-hull'
        }`}
      >
        {/* Glass Bar Background Layer (hidden initially on Hero, appears gradually on scroll) */}
        <div
          id="navbar-bg-layer"
          ref={bgLayerRef}
          className={`pointer-events-none absolute inset-0 transition-colors duration-300 opacity-0 ${
            isDark ? 'glass-dark' : 'glass-light'
          }`}
        />

        <div className="relative z-10 mx-auto flex h-16 lg:h-[72px] max-w-7xl items-center justify-between gap-3 sm:gap-5 lg:gap-6 xl:gap-8 px-4 sm:px-6 lg:px-8 xl:px-10">
          {/* Zone 1: Single Logo Element (returns cleanly to top Hero frame on click) */}
          <a
            id="navbar-logo-slot"
            href="#hero"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('hero');
            }}
            className="flex items-center gap-3 min-h-[44px] shrink-0 pointer-events-auto will-change-transform z-50"
          >
            <img
              src="/logos/logo-trans.png"
              alt={companyName}
              onLoad={() => ScrollTrigger.refresh()}
              className="h-11 sm:h-13 lg:h-14 xl:h-15 w-auto object-contain filter drop-shadow-sm"
            />
          </a>

          {/* Zone 2: Section Links (Desktop / iPad Landscape >= 1024px) */}
          <nav
            ref={navContainerRef}
            aria-label="Primary"
            className="relative hidden lg:flex items-center gap-5 xl:gap-8 text-[13.5px] xl:text-sm font-medium"
          >
            {links.map((link) => {
              if (link.id === 'stores') {
                return (
                  <div
                    key={link.id}
                    className="relative"
                    onMouseEnter={openStoresDropdown}
                    onMouseLeave={scheduleCloseStoresDropdown}
                    onBlur={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsStoresDropdownOpen(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setIsStoresDropdownOpen(false);
                      }
                    }}
                  >
                    <a
                      ref={(el) => {
                        linkRefs.current[link.id] = el;
                      }}
                      href={`#${link.id}`}
                      data-nav-stagger
                      aria-haspopup="true"
                      aria-expanded={isStoresDropdownOpen}
                      onFocus={openStoresDropdown}
                      onClick={(e) => {
                        e.preventDefault();
                        const isTouchOnly =
                          typeof window !== 'undefined' &&
                          window.matchMedia('(hover: none)').matches;
                        if (isTouchOnly && !isStoresDropdownOpen) {
                          openStoresDropdown();
                          return;
                        }
                        handleNavClick(link.id);
                      }}
                      className={`inline-flex items-center py-2 transition-colors duration-300 whitespace-nowrap shrink-0 drop-shadow-sm font-semibold tracking-wide ${
                        isDark
                          ? 'text-sea-salt/90 hover:text-sonar-cyan'
                          : 'text-deep-hull/85 hover:text-[#00A8CC]'
                      }`}
                    >
                      {link.label}
                    </a>

                    {/* Minimal 2-Column Glass Hover Card (Store Names Only, No Icons) */}
                    <div
                      aria-hidden={!isStoresDropdownOpen}
                      className={`absolute left-1/2 top-full -translate-x-1/2 pt-3 z-50 transition-all duration-200 ease-out ${
                        isStoresDropdownOpen
                          ? 'opacity-100 translate-y-0 pointer-events-auto'
                          : 'opacity-0 translate-y-1.5 pointer-events-none'
                      }`}
                    >
                      <div
                        role="menu"
                        aria-label="Ship store categories"
                        className={`w-[364px] rounded-2xl border p-2.5 backdrop-blur-xl transition-colors duration-300 ${
                          isDark
                            ? 'bg-night-port/92 border-white/15 text-sea-salt shadow-[0_20px_44px_-12px_rgba(4,12,20,0.72)]'
                            : 'bg-sea-salt/95 border-deep-hull/12 text-deep-hull shadow-hull-lg'
                        }`}
                      >
                        <div className="grid grid-cols-2 gap-1">
                          {storeItems.map((store) => (
                            <button
                              key={store.id}
                              type="button"
                              role="menuitem"
                              tabIndex={isStoresDropdownOpen ? 0 : -1}
                              onClick={() => handleStoreSelect(store.id)}
                              className={`w-full rounded-lg px-3 py-2 text-left font-sans text-[13px] font-medium whitespace-nowrap truncate transition-colors duration-150 cursor-pointer ${
                                isDark
                                  ? 'text-sea-salt/85 hover:bg-white/10 hover:text-sonar-cyan'
                                  : 'text-deep-hull/85 hover:bg-harbour-mist/55 hover:text-[#008CAE]'
                              }`}
                            >
                              {store.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              if (link.id === 'services') {
                return (
                  <div
                    key={link.id}
                    className="relative"
                    onMouseEnter={openServicesDropdown}
                    onMouseLeave={scheduleCloseServicesDropdown}
                    onBlur={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsServicesDropdownOpen(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setIsServicesDropdownOpen(false);
                      }
                    }}
                  >
                    <a
                      ref={(el) => {
                        linkRefs.current[link.id] = el;
                      }}
                      href={`#${link.id}`}
                      data-nav-stagger
                      aria-haspopup="true"
                      aria-expanded={isServicesDropdownOpen}
                      onFocus={openServicesDropdown}
                      onClick={(e) => {
                        e.preventDefault();
                        const isTouchOnly =
                          typeof window !== 'undefined' &&
                          window.matchMedia('(hover: none)').matches;
                        if (isTouchOnly && !isServicesDropdownOpen) {
                          openServicesDropdown();
                          return;
                        }
                        handleNavClick(link.id);
                      }}
                      className={`inline-flex items-center py-2 transition-colors duration-300 whitespace-nowrap shrink-0 drop-shadow-sm font-semibold tracking-wide ${
                        isDark
                          ? 'text-sea-salt/90 hover:text-sonar-cyan'
                          : 'text-deep-hull/85 hover:text-[#00A8CC]'
                      }`}
                    >
                      {link.label}
                    </a>

                    {/* Minimal 2-Column Glass Hover Card (9 Technical Services) */}
                    <div
                      aria-hidden={!isServicesDropdownOpen}
                      className={`absolute left-1/2 top-full -translate-x-1/2 pt-3 z-50 transition-all duration-200 ease-out ${
                        isServicesDropdownOpen
                          ? 'opacity-100 translate-y-0 pointer-events-auto'
                          : 'opacity-0 translate-y-1.5 pointer-events-none'
                      }`}
                    >
                      <div
                        role="menu"
                        aria-label="Ship service offerings"
                        className={`w-[508px] max-w-[90vw] rounded-2xl border p-2.5 backdrop-blur-xl transition-colors duration-300 ${
                          isDark
                            ? 'bg-night-port/92 border-white/15 text-sea-salt shadow-[0_20px_44px_-12px_rgba(4,12,20,0.72)]'
                            : 'bg-sea-salt/95 border-deep-hull/12 text-deep-hull shadow-hull-lg'
                        }`}
                      >
                        <div className="grid grid-cols-2 gap-1">
                          {serviceItems.map((service) => (
                            <button
                              key={service.id}
                              type="button"
                              role="menuitem"
                              tabIndex={isServicesDropdownOpen ? 0 : -1}
                              onClick={() => handleServiceSelect(service.name, service.index)}
                              className={`w-full rounded-lg px-3 py-2 text-left font-sans text-[13px] font-medium leading-snug transition-colors duration-150 cursor-pointer ${
                                isDark
                                  ? 'text-sea-salt/85 hover:bg-white/10 hover:text-sonar-cyan'
                                  : 'text-deep-hull/85 hover:bg-harbour-mist/55 hover:text-[#008CAE]'
                              }`}
                            >
                              {service.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <a
                  key={link.id}
                  ref={(el) => {
                    linkRefs.current[link.id] = el;
                  }}
                  href={`#${link.id}`}
                  data-nav-stagger
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavClick(link.id);
                  }}
                  className={`py-1.5 transition-colors duration-300 whitespace-nowrap shrink-0 drop-shadow-sm font-semibold tracking-wide ${
                    isDark
                      ? 'text-sea-salt/90 hover:text-sonar-cyan'
                      : 'text-deep-hull/85 hover:text-[#00A8CC]'
                  }`}
                >
                  {link.label}
                </a>
              );
            })}

            {/* 2px sliding active indicator above active navlink */}
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="pointer-events-none absolute -top-1 left-0 h-[2px] rounded-full opacity-0 transition-colors duration-300 bg-sonar-cyan"
            />
          </nav>

          {/* Zone 3: International Call + Globe Locations + Audio Toggle + Mobile Menu Button */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 lg:gap-3 shrink-0">
            {/* Quick Action: International Line */}
            <a
              href="tel:+19459972408"
              data-nav-stagger
              aria-label="Call International Line: +1 945 9972408"
              title="Call International Line: +1 945 9972408"
              className={`flex h-9 w-9 sm:h-11 sm:w-11 lg:h-10 lg:w-10 items-center justify-center rounded-full border transition-all duration-300 shadow-sm backdrop-blur-md shrink-0 ${
                isDark
                  ? 'border-white/20 bg-white/10 text-white hover:border-sonar-cyan hover:bg-sonar-cyan/25 hover:text-sonar-cyan'
                  : 'border-deep-hull/20 bg-deep-hull/8 text-deep-hull hover:border-sonar-cyan hover:bg-sonar-cyan/15 hover:text-[#00A8CC]'
              }`}
            >
              <PhoneCall size={18} weight="bold" className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </a>

            {/* Quick Action: Worldwide Locations */}
            <button
              type="button"
              data-nav-stagger
              onClick={() => handleNavClick('network')}
              aria-label="Explore Worldwide Locations"
              title="Explore Worldwide Locations"
              className={`flex h-9 w-9 sm:h-11 sm:w-11 lg:h-10 lg:w-10 items-center justify-center rounded-full border transition-all duration-300 shadow-sm backdrop-blur-md shrink-0 cursor-pointer ${
                isDark
                  ? 'border-white/20 bg-white/10 text-white hover:border-sonar-cyan hover:bg-sonar-cyan/25 hover:text-sonar-cyan'
                  : 'border-deep-hull/20 bg-deep-hull/8 text-deep-hull hover:border-sonar-cyan hover:bg-sonar-cyan/15 hover:text-[#00A8CC]'
              }`}
            >
              <GlobeHemisphereWest size={18} weight="bold" className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </button>

            {/* Audio Toggle */}
            <button
              type="button"
              data-nav-stagger
              data-audio-toggle="true"
              onClick={toggleAudio}
              aria-label={
                isAudioEnabled
                  ? navConfig?.audio_label_on
                  : navConfig?.audio_label_off
              }
              title={
                isAudioEnabled
                  ? navConfig?.audio_label_on
                  : navConfig?.audio_label_off
              }
              aria-pressed={isAudioEnabled}
              className={`relative flex h-9 w-9 sm:h-11 sm:w-11 lg:h-10 lg:w-10 items-center justify-center rounded-full border transition-all duration-300 backdrop-blur-md shrink-0 cursor-pointer ${
                isAudioEnabled
                  ? isDark
                    ? 'border-sonar-cyan/80 bg-gradient-to-br from-sonar-cyan/35 via-[#0B5E8E]/45 to-deep-teal/40 text-sonar-cyan shadow-[0_0_18px_-2px_rgba(3,197,236,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] hover:border-sonar-cyan hover:from-sonar-cyan/45 hover:to-deep-teal/50'
                    : 'border-[#009FC2]/85 bg-gradient-to-br from-[#0B5E8E] via-[#007D9C] to-[#03C5EC]/90 text-white shadow-[0_6px_18px_-4px_rgba(3,197,236,0.48),inset_0_1px_0_rgba(255,255,255,0.28)] hover:brightness-105'
                  : isDark
                    ? 'border-white/20 bg-white/10 text-white shadow-sm hover:border-sonar-cyan hover:bg-sonar-cyan/25 hover:text-sonar-cyan'
                    : 'border-deep-hull/20 bg-deep-hull/8 text-deep-hull shadow-sm hover:border-sonar-cyan hover:bg-sonar-cyan/15 hover:text-[#00A8CC]'
              }`}
            >
              {isAudioEnabled && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-sonar-cyan/70 animate-[audioSonarPulse_2.8s_cubic-bezier(0.22,1,0.36,1)_infinite] motion-reduce:hidden"
                />
              )}
              {isAudioEnabled ? (
                <SpeakerHigh size={18} weight="bold" className="relative z-10 h-4 w-4 sm:h-[18px] sm:w-[18px]" />
              ) : (
                <SpeakerSlash size={18} weight="bold" className="relative z-10 h-4 w-4 sm:h-[18px] sm:w-[18px]" />
              )}
            </button>

            {/* Mobile & iPad Portrait Menu Button (< 1024px) */}
            <button
              ref={menuBtnRef}
              type="button"
              data-nav-stagger
              onClick={() => setMobileMenuOpen(!isMobileMenuOpen)}
              aria-label={
                isMobileMenuOpen
                  ? navConfig?.menu_close_label
                  : navConfig?.menu_open_label
              }
              aria-expanded={isMobileMenuOpen}
              className={`flex lg:hidden h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-full border transition-all duration-300 shadow-sm backdrop-blur-md shrink-0 cursor-pointer ${
                isDark
                  ? 'border-white/20 bg-white/10 text-white hover:border-sonar-cyan hover:bg-sonar-cyan/25 hover:text-sonar-cyan'
                  : 'border-deep-hull/20 bg-deep-hull/8 text-deep-hull hover:border-sonar-cyan hover:bg-sonar-cyan/15 hover:text-[#00A8CC]'
              }`}
            >
              {isMobileMenuOpen ? (
                <X size={20} weight="bold" className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
              ) : (
                <List size={20} weight="bold" className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
              )}
            </button>
          </div>
        </div>

        {/* 2px full-width GMS logo gradient scroll progress bar along bottom edge */}
        <div
          data-nav-progress
          className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px] bg-transparent overflow-hidden opacity-0"
        >
          <div
            ref={progressBarRef}
            style={{
              transform: 'scaleX(0)',
              transformOrigin: 'left center',
            }}
            className="h-full w-full bg-[linear-gradient(90deg,#24599A_0%,#00B3CD_34%,#F3DA7B_68%,#C89B38_100%)]"
          />
        </div>
      </header>

      {/* Mobile & Tablet Portrait Full-Screen Sea Salt Overlay with MorphSVG Rising Wave (< 1024px) */}
      <div
        ref={mobileOverlayRef}
        role="dialog"
        aria-modal="true"
        aria-label={companyName}
        className="fixed inset-0 z-50 lg:hidden opacity-0 pointer-events-none"
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full fill-sea-salt"
        >
          <path ref={mobileWavePathRef} d={WAVE_FLAT_BOTTOM} />
        </svg>

        <div
          ref={mobileContentRef}
          className="relative z-10 flex h-full flex-col justify-between px-6 sm:px-10 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.75rem,env(safe-area-inset-bottom))] text-deep-hull"
        >
          {/* Mobile Menu Top Bar */}
          <div className="flex items-center justify-between shrink-0">
            <a
              href="#hero"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('hero');
              }}
              className="flex items-center gap-3 min-h-[44px]"
            >
              <img
                src="/logos/logo-trans.png"
                alt={companyName}
                className="h-10 sm:h-11 w-auto object-contain"
              />
            </a>

            <div className="flex items-center gap-3">
              <button
                type="button"
                data-audio-toggle="true"
                onClick={toggleAudio}
                aria-label={
                  isAudioEnabled
                    ? navConfig?.audio_label_on
                    : navConfig?.audio_label_off
                }
                aria-pressed={isAudioEnabled}
                className={`relative flex h-11 w-11 items-center justify-center rounded-[var(--radius-sm)] border transition-all duration-300 cursor-pointer ${
                  isAudioEnabled
                    ? 'border-[#009FC2]/85 bg-gradient-to-br from-[#0B5E8E] via-[#007D9C] to-[#03C5EC]/90 text-white shadow-[0_6px_16px_-4px_rgba(3,197,236,0.45)]'
                    : 'border-deep-hull/15 text-deep-hull'
                }`}
              >
                {isAudioEnabled && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[var(--radius-sm)] border border-sonar-cyan/65 animate-[audioSonarPulse_2.8s_cubic-bezier(0.22,1,0.36,1)_infinite] motion-reduce:hidden"
                  />
                )}
                {isAudioEnabled ? (
                  <SpeakerHigh size={18} weight="regular" className="relative z-10" />
                ) : (
                  <SpeakerSlash size={18} weight="regular" className="relative z-10" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={navConfig?.menu_close_label}
                className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-sm)] border border-deep-hull/15 text-deep-hull cursor-pointer"
              >
                <X size={20} weight="regular" />
              </button>
            </div>
          </div>

          {/* Mobile Menu Links in Marcellus */}
          <nav aria-label="Mobile" className="flex flex-col gap-3 sm:gap-4 my-auto min-h-0 flex-1 justify-center overflow-y-auto no-scrollbar py-4">
            {links.map((link) => {
              if (link.id === 'stores') {
                return (
                  <div key={link.id} data-mobile-link className="flex flex-col">
                    <div className="flex items-center justify-between">
                      <a
                        href={`#${link.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          handleNavClick(link.id);
                        }}
                        className="font-display text-3xl sm:text-4xl leading-tight py-1 text-deep-hull hover:text-[#00A8CC] transition-colors duration-300"
                      >
                        {link.label}
                      </a>
                      <button
                        type="button"
                        onClick={() => setIsMobileStoresExpanded((prev) => !prev)}
                        aria-expanded={isMobileStoresExpanded}
                        aria-label="Toggle store types"
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-deep-hull/70 hover:text-deep-hull transition-colors cursor-pointer"
                      >
                        <CaretDown
                          size={22}
                          weight="bold"
                          className={`transition-transform duration-200 ${
                            isMobileStoresExpanded ? 'rotate-180' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </div>

                    {isMobileStoresExpanded && (
                      <div className="mt-2 mb-1 grid grid-cols-2 gap-x-4 gap-y-1 pl-1">
                        {storeItems.map((store) => (
                          <button
                            key={store.id}
                            type="button"
                            onClick={() => handleStoreSelect(store.id)}
                            className="min-h-[44px] flex items-center text-left font-sans text-sm font-medium text-deep-hull/75 hover:text-[#008CAE] transition-colors truncate cursor-pointer"
                          >
                            {store.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              if (link.id === 'services') {
                return (
                  <div key={link.id} data-mobile-link className="flex flex-col">
                    <div className="flex items-center justify-between">
                      <a
                        href={`#${link.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          handleNavClick(link.id);
                        }}
                        className="font-display text-3xl sm:text-4xl leading-tight py-1 text-deep-hull hover:text-[#00A8CC] transition-colors duration-300"
                      >
                        {link.label}
                      </a>
                      <button
                        type="button"
                        onClick={() => setIsMobileServicesExpanded((prev) => !prev)}
                        aria-expanded={isMobileServicesExpanded}
                        aria-label="Toggle service items"
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-deep-hull/70 hover:text-deep-hull transition-colors cursor-pointer"
                      >
                        <CaretDown
                          size={22}
                          weight="bold"
                          className={`transition-transform duration-200 ${
                            isMobileServicesExpanded ? 'rotate-180' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </div>

                    {isMobileServicesExpanded && (
                      <div className="mt-2 mb-1 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 pl-1">
                        {serviceItems.map((service) => (
                          <button
                            key={service.id}
                            type="button"
                            onClick={() => handleServiceSelect(service.name, service.index)}
                            className="min-h-[44px] flex items-center text-left font-sans text-[13.5px] font-medium leading-snug text-deep-hull/75 hover:text-[#008CAE] transition-colors cursor-pointer"
                          >
                            {service.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  data-mobile-link
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavClick(link.id);
                  }}
                  className="font-display text-3xl sm:text-4xl leading-tight py-1 text-deep-hull hover:text-[#00A8CC] transition-colors duration-300"
                >
                  {link.label}
                </a>
              );
            })}
          </nav>

          {/* Mobile Menu Bottom CTA */}
          <div data-mobile-link className="pt-4 sm:pt-6 border-t border-deep-teal/20 shrink-0">
            <button
              type="button"
              onClick={handleOpenDirectory}
              className="flex w-full min-h-[48px] items-center justify-center rounded-[var(--radius-sm)] bg-signal-blue py-3.5 text-base font-medium text-sea-salt shadow-hull cursor-pointer transition-colors hover:bg-signal-blue/90"
            >
              {navConfig?.cta_label ?? 'Directory'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export default Navbar;
