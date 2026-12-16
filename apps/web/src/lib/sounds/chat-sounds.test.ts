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

it("plays space and delete lower than letters", async () => {
  applySoundStylePreset("retroquake");
  chatSounds.unlock();
  await flush();
  sounds("insertText", "a");
  const letter = speeds.at(-1)!.value;
  sounds("insertText", " ");
  expect(speeds.at(-1)!.value).toBeLessThan(letter);

  applySoundStylePreset("retro");
  expect(sounds("insertText", "a")).toBe(true);
  expect(sounds("insertText", " ")).toBe(true);
  expect(sounds("deleteContentBackward")).toBe(true);
});

it("defaults to Retro computer with Pulsar key, expected thinking/typing pools, and Dungeon message", () => {
  expect(DEFAULT_SOUND_STYLE).toBe("retro");
  expect(soundStylePreference.get()).toBe("retro");
  expect(activeSoundIds("keys")).toEqual(["pulsar-key"]);
  expect(activeSoundIds("thinking")).toEqual([
    "mainframe-blips",
    "tritone",
    "cluster",
    "dead-channel",
  ]);
  expect(activeSoundIds("typing")).toEqual(["pin-drop", "soft-blip", "deep-soft"]);
  expect(activeSoundIds("attention")).toEqual(["dungeon-message"]);
});

it("keeps each bot on one fixed sound per action without alternating mid-session", async () => {
  applySoundStylePreset("all");
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(new ArrayBuffer(8));
  });

  // Bot 1 gets Mainframe blips (recorded wav); across pauses and long runs it never switches.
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
  expect(botSoundAssignmentsPreference.get()["bot-1"]?.thinking).toBe("mainframe-blips");
  expect(fetched.filter((url) => url.includes("mainframe-blips"))).toHaveLength(1);
  expect(fetched.some((url) => url.includes("tape-data"))).toBe(false);
});

it("distributes all 9 thinking sounds uniquely across 9 newly provisioned bots", () => {
  applySoundStylePreset("all");
  const botIds = Array.from({ length: 9 }, (_, index) => `bot-${index + 1}`);
  provisionBotSounds(botIds);

  const assignments = botSoundAssignmentsPreference.get();
  const thinkingChoices = botIds.map((id) => assignments[id]?.thinking);
  expect(new Set(thinkingChoices).size).toBe(9);
  expect(thinkingChoices).toEqual(activeSoundIds("thinking"));
});

it("distributes Retro computer thinking and typing sounds uniquely across new bots", () => {
  applySoundStylePreset("retro");
  const botIds = ["r-1", "r-2", "r-3", "r-4"];
  provisionBotSounds(botIds);

  const assignments = botSoundAssignmentsPreference.get();
  expect(botIds.map((id) => assignments[id]?.thinking)).toEqual([
    "mainframe-blips",
    "tritone",
    "cluster",
    "dead-channel",
  ]);
  expect(botIds.map((id) => assignments[id]?.typing)).toEqual([
    "pin-drop",
    "soft-blip",
    "deep-soft",
    "pin-drop",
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
  expect(activeSoundIds("sent")).toEqual(["terminal-confirm"]);

  expect(applyCustomSoundMix(saved.id)).toBe(true);
  expect(activeSoundIds("sent")).toEqual(["terminal-confirm", "shotgun-pump"]);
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
