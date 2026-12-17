import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { soundsIn } from "./sound-styles";
import { KEY_VOICES, renderVoice, THINKING_VOICES, TYPING_VOICES } from "./tick-voices";

const VOICES = [THINKING_VOICES, TYPING_VOICES, KEY_VOICES].flatMap((kind) =>
  soundsIn(kind, "all"),
);

describe("tick voices", () => {
  it("renders every synthesized voice as a finite, peak-normalized sound", () => {
    for (const voice of VOICES) {
      if ("url" in voice) continue;
      for (const pitch of [...voice.ticks, ...voice.tocks]) {
        const data = renderVoice(voice, pitch, 48_000, () => 0.5);
        expect(data.every(Number.isFinite)).toBe(true);
        expect(Math.max(...data.map(Math.abs))).toBeCloseTo(1, 5);
      }
    }
  });

  it("records every voice as whole takes of the length it names", () => {
    const recorded = VOICES.filter((voice) => "url" in voice);
    expect(recorded).toHaveLength(5);
    for (const voice of recorded) {
      const file = readFileSync(new URL(`./assets/${voice.id}.wav`, import.meta.url));
      const rate = file.readUInt32LE(24);
      const takes = (file.length - 44) / 2 / (voice.length * rate);
      expect(takes).toBeGreaterThanOrEqual(4);
      expect(takes).toBeCloseTo(Math.round(takes), 6);
    }
  });
});
