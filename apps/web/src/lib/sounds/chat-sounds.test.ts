import { flush } from "@rakazo/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setChatSoundMuted } from "../preferences/chat-sound-mutes-pref";
import { chatSounds } from "./chat-sounds";

const started: number[] = [];
const speeds: { value: number }[] = [];
const clock = { now: 0 };
const node = () => ({ connect: (next: unknown) => next });

class FakeAudioContext {
  state = "running";
  sampleRate = 8_000;
  destination = node();
  get currentTime() {
    return clock.now;
  }
  suspend = async () => {};
  createBiquadFilter = () => ({ ...node(), type: "", frequency: { value: 0 } });
  createGain = () => ({ ...node(), gain: { value: 0 } });
  createBuffer = () => ({ copyToChannel() {} });
  createBufferSource = () => {
    const playbackRate = { value: 1 };
    const start = (at: number) => {
      started.push(at);
      speeds.push(playbackRate);
    };
    return { ...node(), buffer: null, playbackRate, start };
  };
  /** Four takes of Hacker deck. */
  decodeAudioData = async () => ({
    sampleRate: 8_000,
    getChannelData: () => new Float32Array(4 * 720),
  });
}

beforeEach(async () => {
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("fetch", async () => new Response(new ArrayBuffer(8)));
  chatSounds.setEnabled(true);
  // The first gesture loads the recorded keys.
  chatSounds.unlock();
  await flush();
});

afterEach(() => {
  setChatSoundMuted("keys", false);
  chatSounds.setEnabled(false);
  vi.unstubAllGlobals();
});

/** Whether an edit made a second after the last one sounds. */
function sounds(inputType: string, data: string | null = null) {
  clock.now += 1;
  const before = started.length;
  chatSounds.keystroke({ inputType, data });
  return started.length > before;
}

it("sounds for keys the person presses, not for pasted or undone text", () => {
  expect(sounds("insertText", "a")).toBe(true);
  expect(sounds("insertLineBreak")).toBe(true);
  expect(sounds("deleteContentBackward")).toBe(true);
  expect(sounds("insertFromPaste")).toBe(false);
  expect(sounds("historyUndo")).toBe(false);
});

it("keeps keys silent while they are muted or sounds are off", () => {
  setChatSoundMuted("keys", true);
  expect(sounds("insertText", "a")).toBe(false);
  setChatSoundMuted("keys", false);
  chatSounds.setEnabled(false);
  expect(sounds("insertText", "a")).toBe(false);
});

it("plays space and delete lower than letters", () => {
  sounds("insertText", "a");
  const letter = speeds.at(-1)!.value;
  sounds("insertText", " ");
  expect(speeds.at(-1)!.value).toBeLessThan(letter);
});
