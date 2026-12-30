// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { chatSounds } from "../sounds/lazy-chat-sounds";
import { playComputerSound, primeComputerAudio } from "./computer-sounds";

afterEach(() => {
  chatSounds.setEnabled(false);
  vi.unstubAllGlobals();
});

describe("computer sounds", () => {
  it("is a safe no-op when Web Audio is unavailable or sounds are muted", () => {
    chatSounds.setEnabled(true);
    vi.stubGlobal("AudioContext", undefined);
    expect(() => primeComputerAudio()).not.toThrow();
    expect(() => playComputerSound("wake")).not.toThrow();
    expect(() => playComputerSound("ready")).not.toThrow();
    expect(() => playComputerSound("error")).not.toThrow();
  });

  it("stays silent when chat sounds are disabled", () => {
    chatSounds.setEnabled(false);
    const start = vi.fn();
    class FakeAudioContext {
      state = "running";
      currentTime = 1;
      destination = {};
      resume = vi.fn(async () => undefined);
      createBiquadFilter = vi.fn();
      createOscillator = () => ({ start });
      createGain = vi.fn();
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);
    playComputerSound("wake");
    expect(start).not.toHaveBeenCalled();
  });

  it("resumes a suspended AudioContext and schedules tones only once running", async () => {
    chatSounds.setEnabled(true);
    const start = vi.fn();
    const stop = vi.fn();
    const disconnect = vi.fn();
    const param = () => ({
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const resume = vi.fn(async function (this: FakeAudioContext) {
      this.state = "running";
    });
    class FakeAudioContext {
      state = "suspended";
      currentTime = 1;
      destination = {};
      resume = resume;
      createBiquadFilter = () => ({
        type: "lowpass",
        frequency: param(),
        Q: param(),
        connect: vi.fn(),
        disconnect,
      });
      createOscillator = () => ({
        type: "sine",
        frequency: param(),
        connect: vi.fn(),
        disconnect,
        start,
        stop,
      });
      createGain = () => ({
        gain: param(),
        connect: vi.fn(),
        disconnect,
      });
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);

    primeComputerAudio();
    expect(resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();

    playComputerSound("wake");
    expect(start).toHaveBeenCalledTimes(4);
    expect(stop).toHaveBeenCalledTimes(4);

    playComputerSound("ready");
    expect(start).toHaveBeenCalledTimes(6);

    playComputerSound("error");
    expect(start).toHaveBeenCalledTimes(8);
  });
});
