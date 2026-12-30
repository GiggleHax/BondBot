import { bestEffort } from "@rakazo/logging/best-effort";
import { chatSounds } from "../sounds/lazy-chat-sounds";

type ComputerSoundKind = "wake" | "ready" | "error";

interface ToneStep {
  freq: number;
  endFreq?: number;
  delay: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctor();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio synchronously inside a click handler so ready/error chimes still play
 * after async boot and screen-connect RPCs settle.
 */
export function primeComputerAudio(): void {
  if (!chatSounds.isEnabled()) return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void bestEffort("resume computer audio", ctx.resume());
  }
}

function scheduleTones(ctx: AudioContext, steps: readonly ToneStep[], cutoffHz: number): void {
  const now = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(cutoffHz, now);
  filter.Q.setValueAtTime(0.65, now);
  filter.connect(ctx.destination);

  let remaining = steps.length;
  for (const step of steps) {
    const start = now + step.delay;
    const stop = start + step.duration;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = step.type ?? "sine";
    osc.frequency.setValueAtTime(step.freq, start);
    if (step.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(step.endFreq, stop);
    }

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(step.gain, start + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, stop);

    osc.connect(env);
    env.connect(filter);
    osc.onended = () => {
      osc.disconnect?.();
      env.disconnect?.();
      remaining -= 1;
      if (remaining === 0) filter.disconnect?.();
    };
    osc.start(start);
    osc.stop(stop + 0.02);
  }
}

function emitKind(ctx: AudioContext, kind: ComputerSoundKind): void {
  switch (kind) {
    case "wake":
      // Tactile low click + ascending warm fifth (D4 -> A4 -> D5) so Wake feels immediate.
      scheduleTones(
        ctx,
        [
          { freq: 220, endFreq: 140, delay: 0, duration: 0.045, gain: 0.06, type: "triangle" },
          { freq: 293.66, delay: 0.01, duration: 0.16, gain: 0.07, type: "triangle" },
          { freq: 440.0, delay: 0.065, duration: 0.18, gain: 0.085, type: "sine" },
          { freq: 587.33, delay: 0.12, duration: 0.24, gain: 0.075, type: "sine" },
        ],
        2200,
      );
      break;
    case "ready":
      // Crisp bright resolution (E5 -> B5) once the live screen connects.
      scheduleTones(
        ctx,
        [
          { freq: 659.25, delay: 0, duration: 0.14, gain: 0.065, type: "sine" },
          { freq: 987.77, delay: 0.065, duration: 0.26, gain: 0.08, type: "sine" },
        ],
        2600,
      );
      break;
    case "error":
      // Soft descending two-note drop when wake/boot fails.
      scheduleTones(
        ctx,
        [
          { freq: 261.63, delay: 0, duration: 0.12, gain: 0.075, type: "triangle" },
          { freq: 196.0, delay: 0.075, duration: 0.2, gain: 0.075, type: "triangle" },
        ],
        1200,
      );
      break;
  }
}

/**
 * Subtle Web Audio feedback for waking a computer, screen connection, and boot failures.
 * Silent when sounds are muted or Web Audio is unavailable.
 */
export function playComputerSound(kind: ComputerSoundKind): void {
  if (!chatSounds.isEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "running") {
    emitKind(ctx, kind);
    return;
  }
  if (ctx.state === "suspended") {
    void bestEffort("resume computer audio", ctx.resume()).then(() => {
      if (chatSounds.isEnabled() && ctx.state === "running") {
        emitKind(ctx, kind);
      }
    });
  }
}
