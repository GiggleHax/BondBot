import { flush } from "@rakazo/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attentionSoundPreference } from "../preferences/attention-sound-pref";
import { setChatSoundMuted } from "../preferences/chat-sound-mutes-pref";
import {
  applySoundStylePreset,
  disabledChatSoundsPreference,
  toggleSoundOption,
} from "../preferences/chat-sound-selections-pref";
import { soundStylePreference } from "../preferences/sound-style-pref";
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
  setChatSoundMuted("sent", false);
  applySoundStylePreset("all");
  disabledChatSoundsPreference.set({});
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
  applySoundStylePreset("retro");
  sounds("insertText", "a");
  const letter = speeds.at(-1)!.value;
  sounds("insertText", " ");
  expect(speeds.at(-1)!.value).toBeLessThan(letter);
});

it("plays the sound style's needs-attention sound until the person picks another", () => {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });
  soundStylePreference.set("retroquake");
  chatSounds.play("attention", "chat-1");
  attentionSoundPreference.set("dungeon-message");
  chatSounds.play("attention", "chat-2");
  expect(fetched).toEqual([
    expect.stringContaining("secret-area"),
    expect.stringContaining("dungeon-message"),
  ]);
});

it("skips individually disabled cues and voices during playback", async () => {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });
  applySoundStylePreset("all");
  toggleSoundOption("sent", "terminal-confirm");
  toggleSoundOption("sent", "original-sent");
  chatSounds.play("sent", "chat-1");
  expect(fetched).toEqual([expect.stringContaining("shotgun-pump")]);

  toggleSoundOption("sent", "shotgun-pump");
  chatSounds.play("sent", "chat-2");
  expect(fetched).toHaveLength(1);
});
