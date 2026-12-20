// Local addition (BondBot): radio static with signals in it, picked by vote.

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
const strike = (t: number, attack: number, decay: number) =>
  clamp(t / attack) * Math.exp(-t / decay);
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
