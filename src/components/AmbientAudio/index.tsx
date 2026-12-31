import { useEffect, useRef } from 'react';
import { AmbientAudioEngine } from '../../lib/audio';
import { useAppStore } from '../../lib/store';

/**
 * Headless controller connecting the site's ambient audio engine to:
 * - Navbar mute/unmute toggle (`isAudioEnabled`)
 * - Current scroll section (`activeSection`) for smooth dynamic levels
 * - Browser tab visibility (`visibilitychange` / `pagehide` / `pageshow`)
 * - Transparent first-interaction unlock if browser autoplay is withheld
 */
export function AmbientAudio() {
  const isAudioEnabled = useAppStore((s) => s.isAudioEnabled);
  const activeSection = useAppStore((s) => s.activeSection);
  const canStartHeavyPreload = useAppStore((s) => s.canStartHeavyPreload);
  const engineRef = useRef<AmbientAudioEngine | null>(null);

  useEffect(() => {
    if (!canStartHeavyPreload) return;
    const initialState = useAppStore.getState();
    const engine = new AmbientAudioEngine(
      initialState.isAudioEnabled,
      initialState.activeSection
    );
    engineRef.current = engine;
    engine.init();

    const onVisibilityChange = () => {
      engine.setTabHidden(document.hidden);
    };
    const onPageHide = () => {
      engine.setTabHidden(true);
    };
    const onPageShow = () => {
      engine.setTabHidden(document.hidden);
    };

    const onGesture = (event: Event) => {
      const target = event.target;
      // Let the Navbar audio button handle its own toggle state without pre-triggering audio
      if (target instanceof Element && target.closest('[data-audio-toggle]')) {
        return;
      }
      engine.handleUserGesture();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    window.addEventListener('pointerdown', onGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('touchstart', onGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('touchend', onGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', onGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('click', onGesture, {
      capture: true,
      passive: true,
    });

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);

      window.removeEventListener('pointerdown', onGesture, { capture: true });
      window.removeEventListener('touchstart', onGesture, { capture: true });
      window.removeEventListener('touchend', onGesture, { capture: true });
      window.removeEventListener('keydown', onGesture, { capture: true });
      window.removeEventListener('click', onGesture, { capture: true });

      engine.destroy();
      engineRef.current = null;
    };
  }, [canStartHeavyPreload]);

  useEffect(() => {
    engineRef.current?.setEnabled(isAudioEnabled);
  }, [isAudioEnabled]);

  useEffect(() => {
    engineRef.current?.setSection(activeSection);
  }, [activeSection]);

  return null;
}
