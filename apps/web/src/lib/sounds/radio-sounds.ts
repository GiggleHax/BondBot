// Local addition (BondBot): radio static with voices and signals in it, picked by vote.

/** A sample at `t` seconds. It keeps its own phase, so it is read once, in order. */
type Signal = (t: number) => number;
type Filter = (x: number) => number;

/** A sound synthesized from a pitch in Hz. Each take comes out a little different. */
export type RadioSound = {
  id: string;
  name: string;
  /** Length in seconds. */
  length: number;
  cutoff: number;
  highpass?: number;
  signal: (kit: Kit, pitch: number) => Signal;
};

type Kit = ReturnType<typeof kit>;

const TAU = 2 * Math.PI;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const swell = (t: number, d: number) => (t < 0 || t > d ? 0 : 0.5 - 0.5 * Math.cos((TAU * t) / d));
const strike = (t: number, attack: number, decay: number) =>
  clamp(t / attack) * Math.exp(-t / decay);
/** The static opens, holds and closes around whatever is inside it. */
const open = (t: number, d: number) =>
  t < 0 || t > d ? 0 : Math.min(1, t / (d * 0.3), (d - t) / (d * 0.45));
/** A pitch sliding from one value to another over `d` seconds. */
const slide = (t: number, from: number, to: number, d: number) =>
  from * (to / from) ** clamp(t / d);

export function biquad(
  type: "lowpass" | "highpass" | "bandpass",
  hz: number,
  q: number,
  rate: number,
): Filter {
  const w = (TAU * hz) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const edge = type === "lowpass" ? 1 - cos : 1 + cos;
  const [b0, b1, b2] =
    type === "bandpass"
      ? [alpha, 0, -alpha]
      : [edge / 2, type === "lowpass" ? edge : -edge, edge / 2];
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** A band whose pitch may move on every sample. */
function resonator(rate: number, width: number) {
  let a = 0;
  let b = 0;
  return (x: number, hz: number) => {
    const g = Math.tan((Math.PI * hz) / rate);
    const band = (a + g * (x - b)) / (1 + g * (g + width));
    const low = b + g * band;
    a = 2 * band - a;
    b = 2 * low - b;
    return band * width;
  };
}

type Vowel = readonly [number, number, number];

/** Vowel shapes: the first three resonances of a large, low throat. */
const VOWELS: readonly Vowel[] = [
  [640, 1_050, 2_200],
  [430, 760, 2_100],
  [300, 640, 2_000],
  [500, 1_500, 2_200],
  [270, 1_850, 2_400],
  [540, 950, 2_100],
  [460, 1_150, 1_500],
];

function kit(rate: number, random: () => number) {
  const noise = () => random() * 2 - 1;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  return {
    noise,
    pick,
    random,
    sine() {
      let phase = 0;
      return (hz: number) => {
        phase += hz / rate;
        return Math.sin(TAU * phase);
      };
    },
    lowpass: (hz: number) => biquad("lowpass", hz, Math.SQRT1_2, rate),
    /** A low voice moving from one vowel to another as `x` goes from 0 to 1. */
    syllable() {
      const from = pick(VOWELS);
      const to = pick(VOWELS.filter((vowel) => vowel !== from));
      const bands = [
        { level: 1, filter: resonator(rate, 0.11) },
        { level: 0.75, filter: resonator(rate, 0.09) },
        { level: 0.35, filter: resonator(rate, 0.07) },
      ];
      let phase = 0;
      let drift = 0;
      return (hz: number, x: number) => {
        drift += noise() * 0.004 - drift * 0.002;
        phase = (phase + (hz * (1 + drift)) / rate) % 1;
        const buzz = (1 - 2 * phase) * 0.8 + (phase < 0.04 ? 0.5 : 0) + noise() * 0.15;
        return bands.reduce((total, { level, filter }, i) => {
          const start = from[i] ?? 0;
          return total + level * filter(buzz, start + ((to[i] ?? 0) - start) * x);
        }, 0);
      };
    },
    /** Shortwave static: narrow hiss that breathes, with stray crackles. */
    static(crackle: number) {
      const low = biquad("bandpass", 900, 0.6, rate);
      const high = biquad("bandpass", 1_500, 1.2, rate);
      const soften = biquad("lowpass", 1_800, 0.7, rate);
      const slow = 3 + random() * 5;
      const fast = 11 + random() * 9;
      const offset = random() * 6;
      let pop = 0;
      return (t: number) => {
        const hiss = noise();
        if (random() < (crackle * 45) / rate) pop = noise() * (1 + random() * 2);
        pop *= 0.985;
        const breath =
          0.75 + 0.18 * Math.sin(TAU * slow * t + offset) + 0.12 * Math.sin(TAU * fast * t);
        return (low(hiss) + 0.6 * high(hiss)) * breath + 0.5 * soften(pop);
      };
    },
  };
}

export const MURMUR: RadioSound = {
  id: "murmur",
  name: "Murmur",
  length: 0.118,
  cutoff: 1_500,
  signal: (k, pitch) => {
    const voice = k.syllable();
    const hiss = k.static(1);
    return (t) =>
      voice(pitch * (1 - 0.1 * clamp(t / 0.11)), clamp(t / 0.1)) * swell(t, 0.112) +
      0.16 * hiss(t) * open(t, 0.118);
  },
};

export const THEY_ARE_COUNTING: RadioSound = {
  id: "they-are-counting",
  name: "They are counting",
  length: 0.078,
  cutoff: 1_100,
  signal: (k, pitch) => {
    const tone = k.sine();
    const hiss = k.static(0);
    const digit = pitch * k.pick([1, 0.84, 1.19, 0.71]);
    const warble = 30 + k.random() * 25;
    return (t) =>
      tone(digit * (1 + 0.09 * Math.sin(TAU * warble * t))) * swell(t, 0.07) +
      0.2 * hiss(t) * open(t, 0.078);
  },
};

export const PULSAR: RadioSound = {
  id: "pulsar",
  name: "Pulsar",
  length: 0.008,
  cutoff: 900,
  signal: (k, pitch) => {
    const tone = k.sine();
    const thud = k.lowpass(900);
    return (t) => 0.6 * (tone(pitch) + thud(k.noise())) * swell(t, 0.007);
  },
};

export const TINY_WHISTLER: RadioSound = {
  id: "tiny-whistler",
  name: "Tiny whistler",
  length: 0.014,
  cutoff: 1_200,
  signal: (k, pitch) => {
    const tone = k.sine();
    return (t) => tone(slide(t, pitch, pitch * 0.45, 0.012)) * swell(t, 0.013);
  },
};

export const PULSAR_KEY: RadioSound = {
  id: "pulsar-key",
  name: "Pulsar key",
  length: 0.034,
  cutoff: 650,
  highpass: 70,
  signal: (k, pitch) => {
    const tone = k.sine();
    const thud = k.lowpass(600);
    return (t) =>
      (tone(slide(t, pitch * 1.3, pitch, 0.012)) + 0.8 * thud(k.noise())) *
      strike(t, 0.0015, 0.008);
  },
};

export const DATA_FROM_NOWHERE: RadioSound = {
  id: "data-from-nowhere",
  name: "Data from nowhere",
  length: 0.18,
  cutoff: 900,
  signal: (k, pitch) => {
    const tone = k.sine();
    const flutter = k.sine();
    const hiss = k.static(0);
    const digits = Array.from({ length: 9 }, () => pitch * k.pick([1, 1.33, 0.75, 0.89]));
    return (t) =>
      tone(digits[Math.min(8, Math.floor(t / 0.02))] ?? pitch) *
        (0.7 + 0.3 * flutter(61)) *
        open(t, 0.175) +
      0.22 * hiss(t) * open(t, 0.18);
  },
};

export const FIRST_CONTACT: RadioSound = {
  id: "first-contact",
  name: "First contact",
  length: 0.48,
  cutoff: 1_000,
  signal: (k, pitch) => {
    const tone = k.sine();
    const beside = k.sine();
    const hiss = k.static(0.4);
    return (t) => {
      const hz = pitch * (1 + 0.22 * Math.sin(TAU * 3.1 * t + 0.6) + 0.05 * Math.sin(TAU * 27 * t));
      return (
        0.6 * (tone(hz) + 0.5 * beside(hz * 1.07)) * swell(t - 0.02, 0.43) +
        0.3 * hiss(t) * open(t, 0.48)
      );
    };
  },
};

/** One take at one pitch, peak-normalized, easing in and out so it never clicks. */
export function renderRadioSound(
  sound: RadioSound,
  pitch: number,
  rate: number,
  random: () => number = Math.random,
): Float32Array<ArrayBuffer> {
  const data = new Float32Array(Math.max(8, Math.round(rate * sound.length)));
  const signal = sound.signal(kit(rate, random), pitch);
  const dull = biquad("lowpass", sound.cutoff, Math.SQRT1_2, rate);
  const lift = biquad("highpass", sound.highpass ?? 160, Math.SQRT1_2, rate);
  const fadeOut = rate * Math.min(0.03, sound.length / 5);
  const fadeIn = fadeOut / 4;
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) {
    const sample =
      lift(dull(signal(i / rate))) * Math.min(1, i / fadeIn, (data.length - i) / fadeOut);
    data[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  for (let i = 0; i < data.length; i += 1) data[i] = (data[i] ?? 0) / (peak || 1);
  return data;
}
