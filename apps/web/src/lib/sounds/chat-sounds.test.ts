import { flush } from "@rakazo/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attentionSoundPreference } from "../preferences/attention-sound-pref";
import {
  botSoundAssignmentsPreference,
  botSoundOverridesPreference,
  provisionBotSounds,
  resetLiveBotSoundScope,
  setBotSoundOverride,
} from "../preferences/bot-sound-assignments-pref";
import { setChatSoundMuted } from "../preferences/chat-sound-mutes-pref";
import {
  activeCustomMixIdPreference,
  activeSoundIds,
  applyCustomSoundMix,
  applySoundStylePreset,
  customSoundMixesPreference,
  disabledChatSoundsPreference,
  saveCustomSoundMix,
  toggleSoundOption,
} from "../preferences/chat-sound-selections-pref";
import { soundStylePreference } from "../preferences/sound-style-pref";
import { chatSounds } from "./chat-sounds";
import { DEFAULT_SOUND_STYLE } from "./sound-styles";

const started: number[] = [];
const speeds: { value: number }[] = [];
const zeroCrossings: number[] = [];
const clock = { now: 0 };
const node = () => ({ connect: (next: unknown) => next });

function countZeroCrossings(samples: Float32Array): number {
  let crossings = 0;
  for (let i = 1; i < samples.length; i += 1) {
    if ((samples[i - 1]! < 0 && samples[i]! >= 0) || (samples[i - 1]! >= 0 && samples[i]! < 0)) {
      crossings += 1;
    }
  }
  return crossings;
}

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
  createBuffer = () => {
    const entry = {
      crossings: 0,
      copyToChannel(data: Float32Array) {
        entry.crossings = countZeroCrossings(data);
      },
    };
    return entry;
  };
  createBufferSource = () => {
    const playbackRate = { value: 1 };
    const source = {
      ...node(),
      buffer: null as { crossings?: number } | null,
      playbackRate,
      start(at: number) {
        started.push(at);
        speeds.push(playbackRate);
        zeroCrossings.push(source.buffer?.crossings ?? 0);
      },
    };
    return source;
  };
  /** Recorded voice takes buffer. */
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
  setChatSoundMuted("thinking", false);
  setChatSoundMuted("typing", false);
  applySoundStylePreset(DEFAULT_SOUND_STYLE);
  disabledChatSoundsPreference.set({});
  customSoundMixesPreference.set([]);
  activeCustomMixIdPreference.set(null);
  botSoundAssignmentsPreference.set({});
  botSoundOverridesPreference.set({});
  resetLiveBotSoundScope();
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

it("plays the identical key sound for letters, space and delete", () => {
  for (const style of ["retroquake"] as const) {
    applySoundStylePreset(style);
    expect(activeSoundIds("keys")).toEqual(["pulsar-key"]);
    expect(sounds("insertText", "a")).toBe(true);
    const letter = { crossings: zeroCrossings.at(-1)!, speed: speeds.at(-1)!.value };
    for (const [type, data] of [
      ["insertText", " "],
      ["deleteContentBackward", null],
      ["insertText", "q"],
      ["insertLineBreak", null],
    ] as const) {
      expect(sounds(type, data)).toBe(true);
      expect(zeroCrossings.at(-1)).toBe(letter.crossings);
      expect(speeds.at(-1)!.value).toBe(letter.speed);
    }
  }
});

it("defaults to Retro computer with the round 12 picks first", () => {
  expect(soundStylePreference.get()).toBe("retro");
  expect(activeSoundIds("keys")).toEqual(["bit-key", "pulsar-key"]);
  expect(activeSoundIds("sent")).toEqual(["data-burst", "robot-ack", "packet-down"]);
  expect(activeSoundIds("tools")).toEqual(["signal-blip"]);
  expect(activeSoundIds("thinking")).toEqual(["machine-murmur", "pin-drop"]);
  expect(activeSoundIds("typing")).toEqual([
    "robot-murmur-text",
    "soft-blip",
    "deep-soft",
    "low-chatter",
    "square-text",
    "signal-text",
  ]);
  expect(activeSoundIds("attention")).toEqual(["robot-hello", "contact"]);
  expect(activeSoundIds("error")).toEqual(["dim-arp-down"]);
});

it("keeps each bot on one fixed sound per action without alternating mid-session", async () => {
  applySoundStylePreset("all");
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });

  // Bot 1 gets Machine murmur; across pauses and long runs it never switches to another voice.
  for (const offset of [0, 3, 15, 30]) {
    clock.now += offset;
    chatSounds.threadEvent(
      {
        type: "thread.progress",
        payload: { reasoning: "Thinking through the problem carefully..." },
        createdAt: new Date().toISOString(),
        threadId: "t-1",
        botId: "bot-1",
      },
      "me",
    );
    await flush();
  }
  expect(botSoundAssignmentsPreference.get()["bot-1"]?.thinking).toBe("machine-murmur");
  expect(fetched.some((url) => url.includes("tape-data"))).toBe(false);
});

it("distributes all 3 thinking sounds uniquely across 3 newly provisioned bots", () => {
  applySoundStylePreset("all");
  const botIds = Array.from({ length: 3 }, (_, index) => `bot-${index + 1}`);
  provisionBotSounds(botIds);

  const assignments = botSoundAssignmentsPreference.get();
  const thinkingChoices = botIds.map((id) => assignments[id]?.thinking);
  expect(new Set(thinkingChoices).size).toBe(3);
  expect(thinkingChoices).toEqual(activeSoundIds("thinking"));
});

it("distributes Retro computer thinking and typing sounds uniquely across new bots", () => {
  applySoundStylePreset("retro");
  const botIds = ["r-1", "r-2", "r-3", "r-4", "r-5"];
  provisionBotSounds(botIds);

  const assignments = botSoundAssignmentsPreference.get();
  expect(botIds.map((id) => assignments[id]?.thinking)).toEqual([
    "machine-murmur",
    "pin-drop",
    "machine-murmur",
    "pin-drop",
    "machine-murmur",
  ]);
  expect(botIds.map((id) => assignments[id]?.typing)).toEqual([
    "robot-murmur-text",
    "soft-blip",
    "deep-soft",
    "low-chatter",
    "square-text",
  ]);
});

it("honors and persists per-bot custom sound overrides and saved global mixes", () => {
  applySoundStylePreset("retro");
  setBotSoundOverride("bot-custom", "error", "pain-grunt");
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });
  chatSounds.play("error", "thread-custom", "bot-custom");
  expect(fetched).toEqual([expect.stringContaining("pain-grunt")]);

  toggleSoundOption("sent", "shotgun-pump");
  const saved = saveCustomSoundMix("My Mix");
  applySoundStylePreset("retro");
  expect(activeSoundIds("sent")).toEqual(["data-burst", "robot-ack", "packet-down"]);

  expect(applyCustomSoundMix(saved.id)).toBe(true);
  expect(activeSoundIds("sent")).toEqual([
    "data-burst",
    "robot-ack",
    "packet-down",
    "shotgun-pump",
  ]);
});

it("plays the style's needs-attention sound, or the style's error sound when picked", () => {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });
  chatSounds.play("attention", "chat-1");
  attentionSoundPreference.set("error");
  chatSounds.play("attention", "chat-2");
  expect(fetched).toEqual([
    expect.stringContaining("robot-hello"),
    expect.stringContaining("dim-arp-down"),
  ]);
});

it("skips individually disabled cues and voices during playback", async () => {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });
  applySoundStylePreset("all");
  for (const id of ["data-burst", "robot-ack", "packet-down"]) toggleSoundOption("sent", id);
  chatSounds.play("sent", "chat-1");
  expect(fetched).toEqual([expect.stringContaining("shotgun-pump")]);

  toggleSoundOption("sent", "shotgun-pump");
  chatSounds.play("sent", "chat-2");
  expect(fetched).toHaveLength(1);
});
