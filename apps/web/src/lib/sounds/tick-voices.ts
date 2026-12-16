import adventureTextUrl from "./assets/adventure-text.wav";
import dataDripUrl from "./assets/data-drip.wav";
import hackerDeckUrl from "./assets/hacker-deck.wav";
import mainframeBlipsUrl from "./assets/mainframe-blips.wav";
import nailgunUrl from "./assets/nailgun.wav";
import pcSpeakerUrl from "./assets/pc-speaker.wav";
import superNailgunUrl from "./assets/super-nailgun.wav";
import tapeDataUrl from "./assets/tape-data.wav";
import type { RadioSound } from "./radio-sounds";
import {
  biquad,
  MURMUR,
  PULSAR,
  PULSAR_KEY,
  renderRadioSound,
  THEY_ARE_COUNTING,
  TINY_WHISTLER,
} from "./radio-sounds";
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

const RADAR_BLIP: ToneVoice = {
  id: "radar-blip",
  name: "Radar blip",
  ticks: [600],
  tocks: [520],
  length: 0.022,
  level: 0.7,
  pulses: [0, 0.012],
  pulseLength: 0.006,
  shape: "soft",
  cutoff: 1_500,
};

const NUMBERS_STATION: ToneVoice = {
  id: "numbers-station",
  name: "Numbers station",
  ticks: [440],
  tocks: [415],
  length: 0.056,
  level: 0.35,
  pulses: [0],
  pulseLength: 0.05,
  shape: "held",
  wobble: 0.004,
  hiss: 0.08,
  cutoff: 1_200,
};

const TRITONE: ToneVoice = {
  ...NUMBERS_STATION,
  id: "tritone",
  name: "Tritone",
  ticks: [400],
  tocks: [380],
  length: 0.066,
  level: 0.4,
  pulseLength: 0.06,
  hiss: 0.06,
  cutoff: 1_100,
  detunes: [Math.SQRT2 - 1],
};

const CLUSTER: ToneVoice = {
  id: "cluster",
  name: "Cluster",
  ticks: [420],
  tocks: [400],
  length: 0.066,
  level: 0.4,
  pulses: [0],
  pulseLength: 0.06,
  shape: "held",
  hiss: 0.05,
  cutoff: 1_000,
  detunes: [0.06, -0.055],
};

const DEAD_CHANNEL: ToneVoice = {
  ...NUMBERS_STATION,
  id: "dead-channel",
  name: "Dead channel",
  ticks: [380],
  tocks: [360],
  length: 0.066,
  level: 0.45,
  pulseLength: 0.06,
  wobble: 0.006,
  hiss: 0.14,
  cutoff: 900,
  detunes: [0.015],
};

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

const SOFT_RADAR: ToneVoice = {
  ...PIN_DROP,
  id: "soft-radar",
  name: "Soft radar",
  ticks: [620],
  tocks: [560],
  length: 0.013,
  level: 0.6,
  pulses: [0, 0.007],
  pulseLength: 0.004,
  cutoff: 1_200,
};

const VELVET: ToneVoice = {
  ...PIN_DROP,
  id: "velvet",
  name: "Velvet",
  ticks: [500],
  tocks: [470],
  length: 0.009,
  level: 0.6,
  pulseLength: 0.008,
  cutoff: 900,
  detunes: [0.01],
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
/** Blips that jump between notes, like a machine working something out. */
const BLIP_NOTES = [0.67, 0.75, 0.84, 1, 1.12];

const MAINFRAME_BLIPS: TickVoice = {
  id: "mainframe-blips",
  name: "Mainframe blips",
  url: mainframeBlipsUrl,
  length: 0.07,
  level: 1.26,
  ticks: BLIP_NOTES,
  tocks: BLIP_NOTES,
};
const TAPE_DATA: TickVoice = {
  ...PLAIN,
  id: "tape-data",
  name: "Tape data",
  url: tapeDataUrl,
  length: 0.085,
  level: 1.2,
};

export const THINKING_VOICES: StyledSounds<TickVoice> = {
  retro: [MAINFRAME_BLIPS, TRITONE, CLUSTER, DEAD_CHANNEL],
  retroquake: [MAINFRAME_BLIPS, TAPE_DATA],
  earlier: [
    RADAR_BLIP,
    NUMBERS_STATION,
    TRITONE,
    CLUSTER,
    DEAD_CHANNEL,
    { ...MURMUR, ticks: [84], tocks: [78], level: 0.6 },
    { ...THEY_ARE_COUNTING, ticks: [430], tocks: [340], level: 0.5 },
  ],
};

const PC_SPEAKER: TickVoice = {
  ...PLAIN,
  id: "pc-speaker",
  name: "PC speaker",
  url: pcSpeakerUrl,
  length: 0.032,
  level: 1.79,
};
const ADVENTURE_TEXT: TickVoice = {
  ...PLAIN,
  id: "adventure-text",
  name: "Adventure text",
  url: adventureTextUrl,
  length: 0.045,
  level: 0.85,
};
const DATA_DRIP: TickVoice = {
  ...PLAIN,
  id: "data-drip",
  name: "Data drip",
  url: dataDripUrl,
  length: 0.045,
  level: 1.49,
};

export const TYPING_VOICES: StyledSounds<TickVoice> = {
  retro: [PIN_DROP, SOFT_BLIP, DEEP_SOFT],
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
  earlier: [
    PIN_DROP,
    SOFT_BLIP,
    SOFT_RADAR,
    VELVET,
    DEEP_SOFT,
    { ...PULSAR, ticks: [330], tocks: [300], level: 0.7 },
    { ...TINY_WHISTLER, ticks: [900], tocks: [800], level: 0.35 },
    PC_SPEAKER,
    ADVENTURE_TEXT,
    DATA_DRIP,
  ],
};

const PULSAR_KEY_VOICE: TickVoice = { ...PULSAR_KEY, ticks: [170], tocks: [135], level: 2.25 };
const HACKER_DECK: TickVoice = {
  ...PLAIN,
  id: "hacker-deck",
  name: "Hacker deck",
  url: hackerDeckUrl,
  length: 0.09,
  level: 0.9,
};
/** Your own keys: letters are ticks; space, new line and delete are tocks. */
export const KEY_VOICES: StyledSounds<TickVoice> = {
  retro: [PULSAR_KEY_VOICE],
  retroquake: [
    { ...PLAIN, id: "nailgun", name: "Nailgun", url: nailgunUrl, length: 0.045, level: 0.89 },
  ],
  earlier: [PULSAR_KEY_VOICE, HACKER_DECK],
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
