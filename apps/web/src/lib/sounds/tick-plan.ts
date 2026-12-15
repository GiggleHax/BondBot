export type TickPace = {
  /** One tick per this many streamed characters, so a fast stream ticks faster than a slow one. */
  charsPerTick: number;
  maxPerChunk: number;
  /** Closest two ticks may sit, in seconds: a flood of text stays a patter, never a buzz. */
  minGap: number;
};
export const TYPING_PACE: TickPace = { charsPerTick: 24, maxPerChunk: 3, minGap: 0.12 };
/** Thinking runs a little quicker, like a machine working something out. */
export const THINKING_PACE: TickPace = { charsPerTick: 16, maxPerChunk: 5, minGap: 0.095 };
/** How far ahead ticks are scheduled. When text stops arriving, the ticks stop this soon after. */
const HORIZON = 0.45;
const FIRST_CHUNK_SPREAD = 0.15;
const JITTER = 0.015;

export type TickState = { nextFree: number; lastArrival: number | null };

export const idleTicks: TickState = { nextFree: 0, lastArrival: null };

/**
 * Audio-clock times for the ticks a chunk of `chars` streamed characters gets, spread across the
 * gap expected before the next chunk (the gap since the last one).
 */
export function planTicks(
  chars: number,
  now: number,
  state: TickState,
  { charsPerTick, maxPerChunk, minGap }: TickPace,
  random: () => number = Math.random,
): { times: number[]; state: TickState } {
  if (chars <= 0) return { times: [], state };
  const count = Math.min(maxPerChunk, Math.max(1, Math.round(chars / charsPerTick)));
  const spread =
    state.lastArrival === null
      ? FIRST_CHUNK_SPREAD
      : Math.min(HORIZON, Math.max(minGap, now - state.lastArrival));
  const step = Math.max(minGap, spread / count);
  const start = Math.max(now, state.nextFree);
  const times: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const previous = times.at(-1);
    const at = Math.max(
      start + i * step + random() * JITTER,
      previous === undefined ? 0 : previous + minGap,
    );
    if (at > now + HORIZON) break;
    times.push(at);
  }
  const last = times.at(-1);
  return {
    times,
    state: { nextFree: last === undefined ? state.nextFree : last + minGap, lastArrival: now },
  };
}

/** Another of `count` versions than the one just played, so a sound never repeats back to back. */
export function nextVariant(count: number, last: number, random: () => number = Math.random) {
  if (count < 2) return 0;
  if (last < 0) return Math.floor(random() * count);
  return (last + 1 + Math.floor(random() * (count - 1))) % count;
}

/** A stream this long without text has ended its burst. */
const BURST_GAP = 1.5;
/** A long unbroken stream changes voice this often. */
const MAX_BURST = 8;

export type BurstVoice = { index: number; since: number };

/**
 * The voice for a chunk arriving at `now`: the same one through a burst, another after a pause or
 * a long run.
 */
export function burstVoice(
  count: number,
  voice: BurstVoice | null,
  lastArrival: number | null,
  now: number,
  random: () => number = Math.random,
): BurstVoice {
  if (
    voice &&
    lastArrival !== null &&
    now - lastArrival < BURST_GAP &&
    now - voice.since < MAX_BURST
  )
    return voice;
  return { index: nextVariant(count, voice?.index ?? -1, random), since: now };
}
