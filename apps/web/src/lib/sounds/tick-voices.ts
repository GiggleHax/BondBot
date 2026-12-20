import bitKeyUrl from "./assets/bit-key.wav";
import lowChatterUrl from "./assets/low-chatter.wav";
import machineMurmurUrl from "./assets/machine-murmur.wav";
import robotMurmurTextUrl from "./assets/robot-murmur-text.wav";
import signalTextUrl from "./assets/signal-text.wav";
import squareTextUrl from "./assets/square-text.wav";
import superNailgunUrl from "./assets/super-nailgun.wav";
import tapeDataUrl from "./assets/tape-data.wav";
import type { RadioSound } from "./radio-sounds";
import { biquad, PULSAR_KEY, renderRadioSound } from "./radio-sounds";
import type { StyledSounds } from "./sound-styles";

type Patter = {
  /** Pitches for alternate ticks and tocks, so a patter never sounds like one note repeating. */
  ticks: number[];
  tocks: number[];
  /** How loud it plays against the other voices. */
  level: number;
};

/** A tiny synthesized sound played as text appears. Pitches in Hz, times in seconds. */
type ToneVoice = Patter & {
  id: string;
  name: string;
  length: number;
  pulses: number[];
  pulseLength: number;
  shape: "soft" | "held";
  wobble?: number;
  hiss?: number;
  cutoff: number;
  /** Extra carriers, each this fraction above or below the pitch. */
  detunes?: number[];
};

type SynthVoice = ToneVoice | (Patter & RadioSound);

/** A recorded voice: one file holding several takes of equal length, back to back. */
export type RecordedVoice = {
  id: string;
  name: string;
  url: string;
  /** Seconds each take lasts. */
  length: number;
  level: number;
  /** Playback speeds for alternate ticks and tocks; a slower one sounds lower. */
  ticks: number[];
  tocks: number[];
};

export type TickVoice = SynthVoice | RecordedVoice;

// Picked in the round 12 vote (2026-12-20); each style lists its default first. RetroQuake is left as it was.
const PIN_DROP: ToneVoice = {
  id: "pin-drop",
  name: "Pin drop",
  ticks: [900],
  tocks: [820],
  length: 0.004,
  level: 0.7,
  pulses: [0],
  pulseLength: 0.003,
  shape: "soft",
  cutoff: 1_400,
};

const SOFT_BLIP: ToneVoice = {
  ...PIN_DROP,
  id: "soft-blip",
  name: "Soft blip",
  ticks: [620, 660],
  tocks: [560],
  length: 0.007,
  level: 0.6,
  pulseLength: 0.006,
  cutoff: 1_200,
};

const DEEP_SOFT: ToneVoice = {
  ...PIN_DROP,
  id: "deep-soft",
  name: "Deep soft",
  ticks: [280],
  tocks: [260],
  length: 0.011,
  level: 0.8,
  pulseLength: 0.01,
  cutoff: 700,
};

const PLAIN = { ticks: [1], tocks: [0.88] };

const TAPE_DATA: TickVoice = {
  ...PLAIN,
  id: "tape-data",
  name: "Tape data",
  url: tapeDataUrl,
  length: 0.085,
  level: 1.2,
};

/** A tiny robot-voice syllable, a machine muttering while it thinks. */
const MACHINE_MURMUR: TickVoice = {
  ...PLAIN,
  id: "machine-murmur",
  name: "Machine murmur",
  url: machineMurmurUrl,
  length: 0.08,
  level: 3.39,
};

export const THINKING_VOICES: StyledSounds<TickVoice> = {
  retro: [MACHINE_MURMUR, PIN_DROP],
  retroquake: [TAPE_DATA],
};

const recorded = (
  id: string,
  name: string,
  url: string,
  length: number,
  level: number,
): TickVoice => ({
  ...PLAIN,
  id,
  name,
  url,
  length,
  level,
});

export const TYPING_VOICES: StyledSounds<TickVoice> = {
  retro: [
    recorded("robot-murmur-text", "Robot murmur", robotMurmurTextUrl, 0.06, 1.67),
    SOFT_BLIP,
    DEEP_SOFT,
    recorded("low-chatter", "Low chatter", lowChatterUrl, 0.04, 1.18),
    recorded("square-text", "Square text", squareTextUrl, 0.04, 2.44),
    recorded("signal-text", "Signal text", signalTextUrl, 0.045, 1.28),
  ],
  retroquake: [
    {
      ...PLAIN,
      id: "super-nailgun",
      name: "Super nailgun",
      url: superNailgunUrl,
      length: 0.045,
      level: 0.72,
    },
  ],
};

const PULSAR_KEY_VOICE: TickVoice = { ...PULSAR_KEY, ticks: [170], tocks: [135], level: 2.25 };
/** Your own keys: every key plays the same take of the same sound (asked for 2026-12-20). */
const BIT_KEY = recorded("bit-key", "Bit key", bitKeyUrl, 0.05, 1.95);
export const KEY_VOICES: StyledSounds<TickVoice> = {
  retro: [BIT_KEY, PULSAR_KEY_VOICE],
  retroquake: [PULSAR_KEY_VOICE],
};

const TAU = 2 * Math.PI;
const PULSE_LEVELS = [1, 0.6];
const ENVELOPES = {
  soft: (t: number, d: number) => (t < 0 || t > d ? 0 : 0.5 - 0.5 * Math.cos((TAU * t) / d)),
  held: (t: number, d: number) => (t < 0 || t > d ? 0 : Math.min(1, t / 0.003, (d - t) / 0.004)),
};

/** One take of a voice at one pitch, peak-normalized. */
export function renderVoice(
  voice: SynthVoice,
  pitch: number,
  rate: number,
  random: () => number = Math.random,
): Float32Array<ArrayBuffer> {
  if ("signal" in voice) return renderRadioSound(voice, pitch, rate, random);
  const length = Math.max(8, Math.round(rate * voice.length));
  const data = new Float32Array(length);
  const filter = biquad("lowpass", voice.cutoff, Math.SQRT1_2, rate);
  const envelope = ENVELOPES[voice.shape];
  const ratios = [1, ...(voice.detunes ?? []).map((detune) => 1 + detune)];
  const weight = ratios.length > 1 ? 0.6 : 1;
  const phases = ratios.map(() => 0);
  const fadeFrom = length - Math.round(rate * 0.002);
  let peak = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / rate;
    let level = 0;
    voice.pulses.forEach((start, k) => {
      level += (PULSE_LEVELS[k] ?? 0.6) * envelope(t - start, voice.pulseLength);
    });
    const bent = pitch * (1 + (voice.wobble ?? 0) * Math.sin(TAU * 5 * t));
    let tone = 0;
    ratios.forEach((ratio, k) => {
      phases[k] = (phases[k] ?? 0) + (bent * ratio) / rate;
      tone += Math.sin(TAU * (phases[k] ?? 0));
    });
    let sample = filter(tone * level * weight + (voice.hiss ?? 0) * (random() * 2 - 1));
    if (i > fadeFrom) sample *= (length - i) / (length - fadeFrom);
    data[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < length; i += 1) data[i] = (data[i] ?? 0) / (peak || 1);
  return data;
}
