/**
 * Ambient Soundscape Engine (`/src/lib/audio.ts`)
 *
 * Plays `/audio.mp3` continuously with studio-grade gain staging:
 * - Master ceiling capped at 40% (`PEAK_SECTION_GAIN = 0.40`).
 * - Smooth dynamic section mix: highest on Hero, Sectors, and Contact/Footer (`0.40`);
 *   softer on intermediate reading/browsing sections (`0.18`).
 * - Dual-voice equal-power overlapping loop crossfade (~3.0s) so loop boundaries never cut.
 * - Gradual fade-in & fade-out on every transition: initial arrival (including Preloader),
 *   loop boundaries, section switches, tab leave/return, and Navbar mute/unmute toggles.
 * - Automatic Web Audio API primary engine with seamless dual-HTMLAudio fallback.
 */

const AUDIO_SRC = '/audio.mp3';

export const PEAK_SECTION_GAIN = 0.4;
export const CALM_SECTION_GAIN = 0.18;

const INITIAL_FADE_IN_SEC = 2.4;
const UNMUTE_FADE_IN_SEC = 1.15;
const MUTE_FADE_OUT_SEC = 0.75;
const TAB_HIDE_FADE_OUT_SEC = 0.45;
const TAB_SHOW_FADE_IN_SEC = 1.2;
const SECTION_RAMP_SEC = 1.5;
const LOOP_XFADE_MAX_SEC = 3.0;

export function getSectionTargetGain(sectionId: string): number {
  switch (sectionId) {
    case 'hero':
    case 'sectors':
    case 'contact':
    case 'footer':
      return PEAK_SECTION_GAIN;
    default:
      return CALM_SECTION_GAIN;
  }
}

function createEqualPowerCurve(direction: 'in' | 'out', steps = 64): Float32Array {
  const curve = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    curve[i] =
      direction === 'in'
        ? Math.sin(t * Math.PI * 0.5)
        : Math.cos(t * Math.PI * 0.5);
  }
  return curve;
}

const FADE_IN_CURVE = createEqualPowerCurve('in', 64);
const FADE_OUT_CURVE = createEqualPowerCurve('out', 64);

function rampParam(
  param: AudioParam,
  ctx: AudioContext,
  target: number,
  durationSec: number
): void {
  const now = ctx.currentTime;
  const current = Number.isFinite(param.value) ? param.value : target;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  if (durationSec <= 0.01) {
    param.setValueAtTime(target, now);
  } else {
    param.linearRampToValueAtTime(target, now + durationSec);
  }
}

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  xfadeOutScheduled: boolean;
}

export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private isLoadingBuffer = false;
  private useHtmlFallback = false;

  // Gain stage chain: voices -> sectionGain -> visibilityGain -> masterMuteGain -> destination
  private sectionGain: GainNode | null = null;
  private visibilityGain: GainNode | null = null;
  private masterMuteGain: GainNode | null = null;

  private activeVoices: ActiveVoice[] = [];
  private nextXfadeCtxTime = 0;
  private loopMonitorId: number | null = null;
  private suspendTimeoutId: number | null = null;
  private isPlaybackStarted = false;
  private hasCompletedInitialFade = false;

  private desiredEnabled = true;
  private isTabHidden = false;
  private currentSectionId = 'hero';
  private isDestroyed = false;

  // Dual-HTMLAudio fallback state (used only if Web Audio decode/context fails)
  private htmlElA: HTMLAudioElement | null = null;
  private htmlElB: HTMLAudioElement | null = null;
  private htmlActiveSlot: 'a' | 'b' = 'a';
  private htmlXfadeInProgress = false;
  private htmlXfadeProgress = 0; // 0 = active at 1, 1 = complete
  private htmlSectionVol = PEAK_SECTION_GAIN;
  private htmlTargetSectionVol = PEAK_SECTION_GAIN;
  private htmlMuteVol = 0;
  private htmlTargetMuteVol = 1;
  private htmlVisVol = 1;
  private htmlTargetVisVol = 1;
  private htmlRafId: number | null = null;
  private htmlLastFrameMs = 0;
  private htmlFadeSpeedMute = 1 / INITIAL_FADE_IN_SEC;
  private htmlFadeSpeedVis = 1 / TAB_SHOW_FADE_IN_SEC;
  private htmlPauseTimeoutId: number | null = null;

  constructor(initialEnabled: boolean, initialSection = 'hero') {
    this.desiredEnabled = initialEnabled;
    this.currentSectionId = initialSection || 'hero';
    this.isTabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.htmlSectionVol = getSectionTargetGain(this.currentSectionId);
    this.htmlTargetSectionVol = this.htmlSectionVol;
    this.htmlVisVol = this.isTabHidden ? 0 : 1;
    this.htmlTargetVisVol = this.htmlVisVol;
  }

  public init(): void {
    if (this.isDestroyed || typeof window === 'undefined') return;
    void this.prepareWebAudio();
  }

  public handleUserGesture(): void {
    if (this.isDestroyed || !this.desiredEnabled || this.isTabHidden) return;

    if (this.useHtmlFallback) {
      void this.ensureHtmlPlaying(
        this.hasCompletedInitialFade ? UNMUTE_FADE_IN_SEC : INITIAL_FADE_IN_SEC
      );
      return;
    }

    if (!this.ctx) {
      void this.prepareWebAudio();
      return;
    }

    if (this.ctx.state === 'suspended') {
      this.clearSuspendTimeout();
      this.ctx
        .resume()
        .then(() => {
          if (this.isDestroyed || !this.desiredEnabled || this.isTabHidden) return;
          this.onContextRunning();
        })
        .catch(() => {});
    } else if (!this.isPlaybackStarted && this.buffer) {
      this.onContextRunning();
    }
  }

  public setEnabled(enabled: boolean): void {
    if (this.isDestroyed || this.desiredEnabled === enabled) return;
    this.desiredEnabled = enabled;

    if (this.useHtmlFallback) {
      this.setHtmlEnabled(enabled);
      return;
    }

    if (!this.ctx || !this.masterMuteGain) {
      if (enabled && !this.ctx) {
        void this.prepareWebAudio();
      }
      return;
    }

    if (enabled) {
      this.clearSuspendTimeout();
      if (this.isTabHidden) return;

      const fadeDur = this.hasCompletedInitialFade
        ? UNMUTE_FADE_IN_SEC
        : INITIAL_FADE_IN_SEC;

      if (this.ctx.state === 'suspended') {
        // Anchor fade start at current (or 0 if never started) before hardware resume
        const startVal = this.isPlaybackStarted
          ? this.masterMuteGain.gain.value
          : 0;
        this.masterMuteGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterMuteGain.gain.setValueAtTime(startVal, this.ctx.currentTime);

        this.ctx
          .resume()
          .then(() => {
            if (this.isDestroyed || !this.desiredEnabled || this.isTabHidden) {
              return;
            }
            this.onContextRunning(fadeDur);
          })
          .catch(() => {});
      } else {
        if (!this.isPlaybackStarted && this.buffer) {
          this.onContextRunning(fadeDur);
        } else {
          rampParam(this.masterMuteGain.gain, this.ctx, 1, fadeDur);
          this.hasCompletedInitialFade = true;
        }
      }
    } else {
      // Gradual fade-out before suspending audio context
      if (this.ctx.state === 'running') {
        rampParam(this.masterMuteGain.gain, this.ctx, 0, MUTE_FADE_OUT_SEC);
        this.scheduleSuspendAfter(MUTE_FADE_OUT_SEC + 0.06);
      }
    }
  }

  public setSection(sectionId: string): void {
    if (this.isDestroyed || !sectionId || sectionId === this.currentSectionId) return;
    this.currentSectionId = sectionId;
    const target = getSectionTargetGain(sectionId);

    if (this.useHtmlFallback) {
      this.htmlTargetSectionVol = target;
      return;
    }

    if (this.ctx && this.sectionGain) {
      rampParam(this.sectionGain.gain, this.ctx, target, SECTION_RAMP_SEC);
    }
  }

  public setTabHidden(hidden: boolean): void {
    if (this.isDestroyed || this.isTabHidden === hidden) return;
    this.isTabHidden = hidden;

    if (this.useHtmlFallback) {
      this.setHtmlTabHidden(hidden);
      return;
    }

    if (!this.ctx || !this.visibilityGain) return;

    if (hidden) {
      if (this.ctx.state === 'running') {
        rampParam(this.visibilityGain.gain, this.ctx, 0, TAB_HIDE_FADE_OUT_SEC);
        this.scheduleSuspendAfter(TAB_HIDE_FADE_OUT_SEC + 0.06);
      }
    } else {
      this.clearSuspendTimeout();
      if (!this.desiredEnabled) return;

      if (this.ctx.state === 'suspended') {
        this.visibilityGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.visibilityGain.gain.setValueAtTime(0, this.ctx.currentTime);
        this.ctx
          .resume()
          .then(() => {
            if (this.isDestroyed || !this.desiredEnabled || this.isTabHidden) {
              return;
            }
            if (this.ctx && this.visibilityGain) {
              if (!this.isPlaybackStarted && this.buffer) {
                this.visibilityGain.gain.setValueAtTime(1, this.ctx.currentTime);
                this.onContextRunning(INITIAL_FADE_IN_SEC);
              } else {
                rampParam(
                  this.visibilityGain.gain,
                  this.ctx,
                  1,
                  TAB_SHOW_FADE_IN_SEC
                );
              }
            }
          })
          .catch(() => {});
      } else if (this.ctx.state === 'running') {
        rampParam(this.visibilityGain.gain, this.ctx, 1, TAB_SHOW_FADE_IN_SEC);
      }
    }
  }

  public destroy(): void {
    this.isDestroyed = true;
    this.clearSuspendTimeout();
    if (this.loopMonitorId !== null) {
      window.clearInterval(this.loopMonitorId);
      this.loopMonitorId = null;
    }

    this.activeVoices.forEach((v) => {
      try {
        v.source.stop();
        v.source.disconnect();
        v.gain.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    });
    this.activeVoices = [];

    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;

    if (this.htmlRafId !== null) {
      window.cancelAnimationFrame(this.htmlRafId);
      this.htmlRafId = null;
    }
    if (this.htmlPauseTimeoutId !== null) {
      window.clearTimeout(this.htmlPauseTimeoutId);
      this.htmlPauseTimeoutId = null;
    }
    [this.htmlElA, this.htmlElB].forEach((el) => {
      if (!el) return;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.htmlElA = null;
    this.htmlElB = null;
  }

  /* -------------------------------------------------------------------------- */
  /*  Web Audio Primary Engine                                                  */
  /* -------------------------------------------------------------------------- */

  private async prepareWebAudio(): Promise<void> {
    if (this.ctx || this.isLoadingBuffer || this.useHtmlFallback) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx) {
      this.activateHtmlFallback();
      return;
    }

    this.isLoadingBuffer = true;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const sectionGain = ctx.createGain();
      const visibilityGain = ctx.createGain();
      const masterMuteGain = ctx.createGain();

      sectionGain.gain.setValueAtTime(
        getSectionTargetGain(this.currentSectionId),
        ctx.currentTime
      );
      visibilityGain.gain.setValueAtTime(this.isTabHidden ? 0 : 1, ctx.currentTime);
      masterMuteGain.gain.setValueAtTime(0, ctx.currentTime);

      sectionGain.connect(visibilityGain);
      visibilityGain.connect(masterMuteGain);
      masterMuteGain.connect(ctx.destination);

      this.sectionGain = sectionGain;
      this.visibilityGain = visibilityGain;
      this.masterMuteGain = masterMuteGain;

      const response = await fetch(AUDIO_SRC, { cache: 'force-cache' });
      if (!response.ok) {
        throw new Error(`Audio fetch failed with ${response.status}`);
      }
      const arrayBuf = await response.arrayBuffer();
      if (this.isDestroyed) return;

      const decoded = await ctx.decodeAudioData(arrayBuf);
      if (this.isDestroyed) return;
      this.buffer = decoded;

      // Attempt immediate automatic playback (even during Preloader) if enabled & visible
      if (this.desiredEnabled && !this.isTabHidden) {
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // Autoplay withheld until user interaction; handled smoothly in handleUserGesture()
          }
        }
        if (
          !this.isDestroyed &&
          this.desiredEnabled &&
          !this.isTabHidden &&
          this.ctx?.state === 'running'
        ) {
          this.onContextRunning(INITIAL_FADE_IN_SEC);
        }
      }
    } catch {
      if (!this.isDestroyed) {
        this.activateHtmlFallback();
      }
    } finally {
      this.isLoadingBuffer = false;
    }
  }

  private onContextRunning(fadeInSec = UNMUTE_FADE_IN_SEC): void {
    const ctx = this.ctx;
    const master = this.masterMuteGain;
    const vis = this.visibilityGain;
    const sec = this.sectionGain;
    if (!ctx || !master || !vis || !sec || !this.buffer) return;

    // Ensure section gain reflects any scroll changes that happened while suspended
    rampParam(
      sec.gain,
      ctx,
      getSectionTargetGain(this.currentSectionId),
      0.6
    );
    rampParam(vis.gain, ctx, this.isTabHidden ? 0 : 1, 0.3);

    if (!this.isPlaybackStarted) {
      this.isPlaybackStarted = true;
      this.startVoiceAt(ctx.currentTime, false);
      this.startLoopMonitor();
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(0, ctx.currentTime);
      rampParam(master.gain, ctx, 1, INITIAL_FADE_IN_SEC);
      this.hasCompletedInitialFade = true;
    } else if (this.desiredEnabled && !this.isTabHidden) {
      rampParam(master.gain, ctx, 1, fadeInSec);
      this.hasCompletedInitialFade = true;
    }
  }

  private getCrossfadeDuration(bufferDuration: number): number {
    return Math.min(LOOP_XFADE_MAX_SEC, Math.max(0.4, bufferDuration * 0.18));
  }

  private startVoiceAt(startTime: number, fadeInForLoop: boolean): void {
    const ctx = this.ctx;
    const buffer = this.buffer;
    const sectionGain = this.sectionGain;
    if (!ctx || !buffer || !sectionGain) return;

    const xfadeDur = this.getCrossfadeDuration(buffer.duration);
    const voiceGain = ctx.createGain();
    voiceGain.connect(sectionGain);

    if (fadeInForLoop) {
      voiceGain.gain.setValueAtTime(0, startTime);
      voiceGain.gain.setValueCurveAtTime(
        FADE_IN_CURVE as unknown as Float32Array<ArrayBuffer>,
        startTime,
        xfadeDur
      );
    } else {
      voiceGain.gain.setValueAtTime(1, startTime);
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(voiceGain);
    source.start(startTime, 0);

    const entry: ActiveVoice = {
      source,
      gain: voiceGain,
      xfadeOutScheduled: false,
    };

    source.onended = () => {
      try {
        source.disconnect();
        voiceGain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      this.activeVoices = this.activeVoices.filter((v) => v !== entry);
    };

    this.activeVoices.push(entry);
    this.nextXfadeCtxTime = startTime + Math.max(0.2, buffer.duration - xfadeDur);
  }

  private startLoopMonitor(): void {
    if (this.loopMonitorId !== null) return;
    this.loopMonitorId = window.setInterval(() => {
      const ctx = this.ctx;
      const buffer = this.buffer;
      if (
        this.isDestroyed ||
        !ctx ||
        !buffer ||
        ctx.state !== 'running' ||
        !this.isPlaybackStarted
      ) {
        return;
      }

      // Schedule next overlapping crossfade cycle ~1.5s ahead of the loop tail on hardware clock
      if (ctx.currentTime >= this.nextXfadeCtxTime - 1.5) {
        const xfadeStart = Math.max(ctx.currentTime + 0.04, this.nextXfadeCtxTime);
        const xfadeDur = this.getCrossfadeDuration(buffer.duration);

        const outgoing = this.activeVoices[this.activeVoices.length - 1];
        if (outgoing && !outgoing.xfadeOutScheduled) {
          outgoing.xfadeOutScheduled = true;
          outgoing.gain.gain.setValueCurveAtTime(
            FADE_OUT_CURVE as unknown as Float32Array<ArrayBuffer>,
            xfadeStart,
            xfadeDur
          );
          try {
            outgoing.source.stop(xfadeStart + xfadeDur + 0.08);
          } catch {
            // Ignore if already scheduled
          }
        }

        this.startVoiceAt(xfadeStart, true);
      }
    }, 350);
  }

  private clearSuspendTimeout(): void {
    if (this.suspendTimeoutId !== null) {
      window.clearTimeout(this.suspendTimeoutId);
      this.suspendTimeoutId = null;
    }
  }

  private scheduleSuspendAfter(seconds: number): void {
    this.clearSuspendTimeout();
    this.suspendTimeoutId = window.setTimeout(() => {
      this.suspendTimeoutId = null;
      if (this.isDestroyed || !this.ctx) return;
      const shouldBeSilent = !this.desiredEnabled || this.isTabHidden;
      if (shouldBeSilent && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, Math.round(seconds * 1000));
  }

  /* -------------------------------------------------------------------------- */
  /*  Dual-HTMLAudio Fallback Engine (only if Web Audio unavailable/blocked)    */
  /* -------------------------------------------------------------------------- */

  private activateHtmlFallback(): void {
    if (this.useHtmlFallback || this.isDestroyed) return;
    this.useHtmlFallback = true;

    const createEl = () => {
      const el = new Audio(AUDIO_SRC);
      el.preload = 'auto';
      el.volume = 0;
      return el;
    };

    this.htmlElA = createEl();
    this.htmlElB = createEl();
    this.startHtmlTick();

    if (this.desiredEnabled && !this.isTabHidden) {
      void this.ensureHtmlPlaying(INITIAL_FADE_IN_SEC);
    }
  }

  private async ensureHtmlPlaying(fadeSec: number): Promise<void> {
    if (!this.htmlElA || !this.htmlElB) return;
    if (this.htmlPauseTimeoutId !== null) {
      window.clearTimeout(this.htmlPauseTimeoutId);
      this.htmlPauseTimeoutId = null;
    }

    const active = this.htmlActiveSlot === 'a' ? this.htmlElA : this.htmlElB;
    this.htmlTargetMuteVol = 1;
    this.htmlFadeSpeedMute = 1 / Math.max(0.2, fadeSec);

    try {
      if (active.paused) {
        await active.play();
      }
      this.hasCompletedInitialFade = true;
    } catch {
      // Autoplay deferred until first click/tap/key
    }
  }

  private setHtmlEnabled(enabled: boolean): void {
    if (this.htmlPauseTimeoutId !== null) {
      window.clearTimeout(this.htmlPauseTimeoutId);
      this.htmlPauseTimeoutId = null;
    }

    if (enabled) {
      if (!this.isTabHidden) {
        void this.ensureHtmlPlaying(
          this.hasCompletedInitialFade ? UNMUTE_FADE_IN_SEC : INITIAL_FADE_IN_SEC
        );
      }
    } else {
      this.htmlTargetMuteVol = 0;
      this.htmlFadeSpeedMute = 1 / MUTE_FADE_OUT_SEC;
      this.htmlPauseTimeoutId = window.setTimeout(() => {
        if (!this.desiredEnabled) {
          this.htmlElA?.pause();
          this.htmlElB?.pause();
        }
      }, Math.round((MUTE_FADE_OUT_SEC + 0.08) * 1000));
    }
  }

  private setHtmlTabHidden(hidden: boolean): void {
    if (this.htmlPauseTimeoutId !== null) {
      window.clearTimeout(this.htmlPauseTimeoutId);
      this.htmlPauseTimeoutId = null;
    }

    if (hidden) {
      this.htmlTargetVisVol = 0;
      this.htmlFadeSpeedVis = 1 / TAB_HIDE_FADE_OUT_SEC;
      this.htmlPauseTimeoutId = window.setTimeout(() => {
        if (this.isTabHidden) {
          this.htmlElA?.pause();
          this.htmlElB?.pause();
        }
      }, Math.round((TAB_HIDE_FADE_OUT_SEC + 0.08) * 1000));
    } else {
      this.htmlTargetVisVol = 1;
      this.htmlFadeSpeedVis = 1 / TAB_SHOW_FADE_IN_SEC;
      if (this.desiredEnabled) {
        void this.ensureHtmlPlaying(TAB_SHOW_FADE_IN_SEC);
      }
    }
  }

  private startHtmlTick(): void {
    if (this.htmlRafId !== null) return;
    this.htmlLastFrameMs = performance.now();

    const step = (now: number) => {
      if (this.isDestroyed) return;
      const dt = Math.min(0.1, Math.max(0.001, (now - this.htmlLastFrameMs) / 1000));
      this.htmlLastFrameMs = now;

      const moveTowards = (cur: number, target: number, rate: number) => {
        if (Math.abs(target - cur) <= rate * dt) return target;
        return cur + Math.sign(target - cur) * rate * dt;
      };

      this.htmlMuteVol = moveTowards(
        this.htmlMuteVol,
        this.htmlTargetMuteVol,
        this.htmlFadeSpeedMute
      );
      this.htmlVisVol = moveTowards(
        this.htmlVisVol,
        this.htmlTargetVisVol,
        this.htmlFadeSpeedVis
      );
      this.htmlSectionVol = moveTowards(
        this.htmlSectionVol,
        this.htmlTargetSectionVol,
        0.35 / SECTION_RAMP_SEC
      );

      const primary = this.htmlActiveSlot === 'a' ? this.htmlElA : this.htmlElB;
      const secondary = this.htmlActiveSlot === 'a' ? this.htmlElB : this.htmlElA;

      if (primary && secondary) {
        const dur = primary.duration;
        const xfadeDur = Number.isFinite(dur) && dur > 2 ? Math.min(3.0, dur * 0.2) : 2.5;

        if (
          !this.htmlXfadeInProgress &&
          !primary.paused &&
          Number.isFinite(dur) &&
          dur > 1 &&
          dur - primary.currentTime <= xfadeDur
        ) {
          this.htmlXfadeInProgress = true;
          this.htmlXfadeProgress = 0;
          secondary.currentTime = 0;
          secondary.play().catch(() => {});
        }

        const envelope = this.htmlMuteVol * this.htmlVisVol * this.htmlSectionVol;

        if (this.htmlXfadeInProgress) {
          this.htmlXfadeProgress = Math.min(
            1,
            this.htmlXfadeProgress + dt / Math.max(0.4, xfadeDur)
          );
          const angle = this.htmlXfadeProgress * Math.PI * 0.5;
          primary.volume = Math.max(0, Math.min(1, Math.cos(angle) * envelope));
          secondary.volume = Math.max(0, Math.min(1, Math.sin(angle) * envelope));

          if (this.htmlXfadeProgress >= 1) {
            primary.pause();
            primary.currentTime = 0;
            this.htmlActiveSlot = this.htmlActiveSlot === 'a' ? 'b' : 'a';
            this.htmlXfadeInProgress = false;
            this.htmlXfadeProgress = 0;
          }
        } else {
          primary.volume = Math.max(0, Math.min(1, envelope));
          secondary.volume = 0;
        }
      }

      this.htmlRafId = window.requestAnimationFrame(step);
    };

    this.htmlRafId = window.requestAnimationFrame(step);
  }
}
