import type { ProductEvent } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { attentionSoundPreference } from "../preferences/attention-sound-pref";
import type { ChatSoundKind } from "../preferences/chat-sound-mutes-pref";
import { mutedChatSoundsPreference } from "../preferences/chat-sound-mutes-pref";
import { soundStylePreference } from "../preferences/sound-style-pref";
import attentionUrl from "./assets/attention.m4a";
import baseComputerUrl from "./assets/base-computer.m4a";
import computingUrl from "./assets/computing.m4a";
import dungeonMessageUrl from "./assets/dungeon-message.m4a";
import errorUrl from "./assets/error.m4a";
import painGruntUrl from "./assets/pain-grunt.m4a";
import secretAreaUrl from "./assets/secret-area.m4a";
import sentUrl from "./assets/sent.m4a";
import sentUrl2 from "./assets/sent-2.m4a";
import sentUrl3 from "./assets/sent-3.m4a";
import sentUrl4 from "./assets/sent-4.m4a";
import shotgunPumpUrl from "./assets/shotgun-pump.m4a";
import terminalConfirmUrl from "./assets/terminal-confirm.m4a";
import workingUrl from "./assets/working.m4a";
import workingUrl2 from "./assets/working-2.m4a";
import workingUrl3 from "./assets/working-3.m4a";
import workingUrl4 from "./assets/working-4.m4a";
import type { AttentionSoundId } from "./attention-sounds";
import type { ChatSoundCue, StreamedChars } from "./chat-sound-events";
import { chatSoundFor } from "./chat-sound-events";
import type { RadioSound } from "./radio-sounds";
import { DATA_FROM_NOWHERE, FIRST_CONTACT, renderRadioSound } from "./radio-sounds";
import type { StyledSounds } from "./sound-styles";
import { soundsIn } from "./sound-styles";
import type { BurstVoice, TickPace, TickState } from "./tick-plan";
import {
  burstVoice,
  idleTicks,
  nextVariant,
  planTicks,
  THINKING_PACE,
  TYPING_PACE,
} from "./tick-plan";
import type { RecordedVoice, TickVoice } from "./tick-voices";
import { KEY_VOICES, renderVoice, THINKING_VOICES, TYPING_VOICES } from "./tick-voices";

/** A sound file, or one synthesized afresh each time it plays. `level` is its peak before the cue's. */
type CueSource = string | { sound: RadioSound; pitch: number; level: number };

/** Every cue comes in styles. Needs attention follows the style unless the person picks one. */
const CUE_SOURCES: Record<ChatSoundCue, StyledSounds<CueSource>> = {
  sent: {
    retro: [terminalConfirmUrl],
    retroquake: [shotgunPumpUrl],
    earlier: [sentUrl, sentUrl2, sentUrl3, sentUrl4],
  },
  working: {
    retro: [computingUrl],
    retroquake: [baseComputerUrl],
    earlier: [
      workingUrl,
      workingUrl2,
      workingUrl3,
      workingUrl4,
      { sound: DATA_FROM_NOWHERE, pitch: 330, level: 0.05 },
    ],
  },
  attention: {
    retro: [dungeonMessageUrl],
    retroquake: [secretAreaUrl],
    earlier: [dungeonMessageUrl],
  },
  error: { retro: [errorUrl], retroquake: [painGruntUrl], earlier: [errorUrl] },
};
const ATTENTION_SOURCES: Record<Exclude<AttentionSoundId, "style">, CueSource> = {
  "dungeon-message": dungeonMessageUrl,
  "first-contact": { sound: FIRST_CONTACT, pitch: 330, level: 0.083 },
  error: errorUrl,
  chime: attentionUrl,
};

const CUE_KINDS: Record<ChatSoundCue, ChatSoundKind> = {
  sent: "sent",
  working: "tools",
  attention: "attention",
  error: "error",
};
/** The sounds that only keep you company play far under the ones that ask for you. */
const CUE_LEVELS: Record<ChatSoundCue, number> = {
  sent: 0.6,
  working: 0.25,
  attention: 1,
  error: 1,
};

/** The voices the chosen style plays. */
const voicesFor = (kind: TickKind) => soundsIn(VOICES[kind], soundStylePreference.get());

const muted = (kind: ChatSoundKind) => mutedChatSoundsPreference.get().includes(kind);

/** A cue for the same chat inside this window plays once, whichever stream reported it first. */
const REPEAT_MS: Record<ChatSoundCue, number> = {
  sent: 300,
  working: 1_200,
  attention: 5_000,
  error: 5_000,
};

/** Barely there: thinking and typing should be noticed only if you listen for them. */
const TICK_PEAK = 0.022;
type TickKind = keyof StreamedChars | "keys";
const VOICES: Record<TickKind, StyledSounds<TickVoice>> = {
  thinking: THINKING_VOICES,
  typing: TYPING_VOICES,
  keys: KEY_VOICES,
};
const PACES: Record<keyof StreamedChars, TickPace> = {
  thinking: THINKING_PACE,
  typing: TYPING_PACE,
};
/** Seconds between the ticks of a preview, and how many it plays. */
const PREVIEW_PATTER: Record<TickKind, [step: number, count: number]> = {
  thinking: [0.11, 5],
  typing: [0.065, 7],
  keys: [0.12, 7],
};
/** A held-down key repeats faster than anyone types; its sounds never sit closer than this. */
const MIN_KEY_GAP = 0.04;
/** Edits a person makes key by key, unlike a paste, an undo or a dropped file. */
const KEYED_EDIT = /^(insert(Text|CompositionText|LineBreak)|deleteContent(Backward|Forward))$/;
/** Each pitch is rendered as a few slightly detuned takes, so no two ticks in a row match. */
const TAKES = 3;
const DETUNE = 0.05;
/** Recorded takes drift this much in speed for the same reason. */
const DRIFT = 0.04;

type Take = { buffer: AudioBuffer; speed: number };
type TickBank = { ticks: Take[]; tocks: Take[] };
type TickStream = { state: TickState; tock: boolean; voice: BurstVoice | null };

class ChatSounds {
  private enabled = false;
  private ctx: AudioContext | null = null;
  private output: AudioNode | null = null;
  private cues = new Map<string, Promise<AudioBuffer>>();
  private lastKey = Number.NEGATIVE_INFINITY;
  private keyVoice: BurstVoice | null = null;
  private lastVariant = new Map<ChatSoundCue, number>();
  private tickBanks = new Map<TickVoice, TickBank>();
  /** Each bot's thinking and typing tick on their own, even when two bots stream at once. */
  private tickStreams = new Map<string, TickStream>();
  private lastPlayed = new Map<string, number>();
  private previewSources: AudioBufferSourceNode[] = [];
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewToken = 0;

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    // Switched off, the audio device is let go; the next gesture after switching on resumes it.
    if (!enabled && this.ctx?.state === "running") {
      void bestEffort("suspend chat sounds", this.ctx.suspend());
    }
  }

  /** Stops any currently playing settings audition sound. */
  stopPreview() {
    this.previewToken += 1;
    if (this.previewTimer !== null) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    for (const source of this.previewSources) {
      try {
        source.stop();
      } catch {
        // Already ended.
      }
    }
    this.previewSources = [];
  }

  /** Auditions a file-based cue directly from Settings, even while muted or disabled. */
  async previewCue(cue: ChatSoundCue): Promise<number> {
    this.stopPreview();
    const token = this.previewToken;
    const ctx = await this.resumeForPreview();
    if (!ctx || token !== this.previewToken) return 0;
    const buffer = await this.cue(ctx, cue);
    if (token !== this.previewToken) return 0;
    const source = this.start(ctx, buffer, ctx.currentTime, CUE_LEVELS[cue]);
    if (source) this.previewSources.push(source);
    const durationMs = Math.max(250, Math.round(buffer.duration * 1000));
    this.schedulePreviewCleanup(durationMs, token);
    return durationMs;
  }

  /** Auditions a thinking, typing or key voice directly from Settings. */
  async previewVoice(kind: TickKind, voice: TickVoice): Promise<number> {
    this.stopPreview();
    const token = this.previewToken;
    const ctx = await this.resumeForPreview();
    if (!ctx || token !== this.previewToken) return 0;
    const bank = this.tickBank(ctx, voice) ?? (await this.loadTicks(ctx, voice));
    if (!bank || token !== this.previewToken) return 0;
    const [step, count] = PREVIEW_PATTER[kind];
    const baseTime = ctx.currentTime + 0.015;
    // Audition level is clearly audible on laptop/phone speakers without clipping.
    const gain = Math.min(0.45, 0.12 * voice.level);
    for (let i = 0; i < count; i += 1) {
      const takes = i % 2 === 1 ? bank.tocks : bank.ticks;
      const take = takes[(i * 3) % takes.length];
      if (!take) continue;
      const source = this.start(ctx, take.buffer, baseTime + i * step, gain, take.speed);
      if (source) this.previewSources.push(source);
    }
    const durationMs = Math.round((count * step + voice.length) * 1000);
    this.schedulePreviewCleanup(durationMs, token);
    return durationMs;
  }

  private async resumeForPreview(): Promise<AudioContext | null> {
    const ctx = this.context();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      await bestEffort("resume chat sounds for preview", ctx.resume());
    }
    return ctx.state === "running" ? ctx : null;
  }

  private schedulePreviewCleanup(durationMs: number, token: number) {
    if (this.previewTimer !== null) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.previewTimer = setTimeout(() => {
      if (token !== this.previewToken) return;
      this.previewTimer = null;
      this.previewSources = [];
      if (!this.enabled && this.ctx?.state === "running") {
        void bestEffort("suspend chat sounds after preview", this.ctx.suspend());
      }
    }, durationMs + 200);
  }

  /** Browsers start audio only after a gesture, so the shell calls this from one. */
  unlock() {
    if (!this.enabled) return;
    const ctx = this.context();
    if (!ctx) return;
    if (ctx.state === "suspended") void bestEffort("resume chat sounds", ctx.resume());
    // Recorded keys load ahead, so the first one pressed already sounds.
    if (!muted("keys")) for (const voice of voicesFor("keys")) this.tickBank(ctx, voice);
  }

  /** A sound for a live event in the open chat. */
  threadEvent(
    event: Pick<ProductEvent, "type" | "payload" | "createdAt" | "threadId" | "botId">,
    meId: string | undefined,
  ) {
    if (!this.enabled) return;
    const sound = chatSoundFor(event, meId);
    if (!sound) return;
    if ("cue" in sound) this.play(sound.cue, event.threadId);
    else {
      this.streamed(event.botId, "thinking", sound.streamed.thinking);
      this.streamed(event.botId, "typing", sound.streamed.typing);
    }
  }

  play(cue: ChatSoundCue, threadId: string) {
    const ctx = this.running();
    if (!ctx || muted(CUE_KINDS[cue])) return;
    const key = `${threadId}:${cue}`;
    const now = Date.now();
    if (now - (this.lastPlayed.get(key) ?? Number.NEGATIVE_INFINITY) < REPEAT_MS[cue]) return;
    this.lastPlayed.set(key, now);
    void bestEffort(
      "play chat sound",
      this.cue(ctx, cue).then((buffer) =>
        this.start(ctx, buffer, ctx.currentTime, CUE_LEVELS[cue]),
      ),
    );
  }

  /** A sound for one edit the person makes in the message box. */
  keystroke({ inputType, data }: Pick<InputEvent, "inputType" | "data">) {
    if (!KEYED_EDIT.test(inputType)) return;
    const ctx = this.running();
    if (!ctx || muted("keys")) return;
    const now = ctx.currentTime;
    if (now - this.lastKey < MIN_KEY_GAP) return;
    const voices = voicesFor("keys");
    this.keyVoice = burstVoice(voices.length, this.keyVoice, this.lastKey, now);
    this.lastKey = now;
    // The style may have changed to one with fewer voices since this burst began.
    const voice = voices[this.keyVoice.index % voices.length];
    if (voice) this.tick(ctx, voice, data === null || data === " ", now);
  }

  private streamed(botId: string, kind: keyof StreamedChars, chars: number) {
    if (chars <= 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const ctx = this.running();
    if (!ctx || muted(kind)) return;
    const voices = voicesFor(kind);
    const key = `${botId}:${kind}`;
    const stream = this.tickStreams.get(key) ?? { state: idleTicks, tock: false, voice: null };
    const now = ctx.currentTime;
    stream.voice = burstVoice(voices.length, stream.voice, stream.state.lastArrival, now);
    const planned = planTicks(chars, now, stream.state, PACES[kind]);
    stream.state = planned.state;
    this.tickStreams.set(key, stream);
    const voice = voices[stream.voice.index % voices.length];
    if (!voice) return;
    for (const at of planned.times) {
      this.tick(ctx, voice, stream.tock, at);
      stream.tock = !stream.tock;
    }
  }

  private tick(ctx: AudioContext, voice: TickVoice, tock: boolean, at: number) {
    const bank = this.tickBank(ctx, voice);
    if (!bank) return;
    const takes = tock ? bank.tocks : bank.ticks;
    const take = takes[Math.floor(Math.random() * takes.length)];
    if (!take) return;
    const drift = "url" in voice ? 1 + (Math.random() * 2 - 1) * DRIFT : 1;
    const level = TICK_PEAK * voice.level * (0.6 + Math.random() * 0.4);
    this.start(ctx, take.buffer, at, level, take.speed * drift);
  }

  /** A voice's takes, or null while a recorded one is still loading: its ticks stay silent until then. */
  private tickBank(ctx: AudioContext, voice: TickVoice): TickBank | null {
    const cached = this.tickBanks.get(voice);
    if (cached) return cached;
    if ("url" in voice) {
      void bestEffort("load tick voice", this.recordedBank(ctx, voice));
      return null;
    }
    const render = (pitches: number[]) =>
      pitches.flatMap((pitch) =>
        Array.from({ length: TAKES }, () => {
          const data = renderVoice(
            voice,
            pitch * (1 + (Math.random() * 2 - 1) * DETUNE),
            ctx.sampleRate,
          );
          const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
          buffer.copyToChannel(data, 0);
          return { buffer, speed: 1 };
        }),
      );
    const bank = { ticks: render(voice.ticks), tocks: render(voice.tocks) };
    this.tickBanks.set(voice, bank);
    return bank;
  }

  private async loadTicks(ctx: AudioContext, voice: TickVoice): Promise<TickBank | null> {
    return "url" in voice ? this.recordedBank(ctx, voice) : this.tickBank(ctx, voice);
  }

  private async recordedBank(ctx: AudioContext, voice: RecordedVoice): Promise<TickBank> {
    const recording = await this.file(ctx, voice.url);
    const cached = this.tickBanks.get(voice);
    if (cached) return cached;
    const size = Math.round(voice.length * recording.sampleRate);
    const samples = recording.getChannelData(0);
    const buffers = Array.from({ length: Math.round(samples.length / size) }, (_, i) => {
      const buffer = ctx.createBuffer(1, size, recording.sampleRate);
      buffer.copyToChannel(samples.subarray(i * size, (i + 1) * size), 0);
      return buffer;
    });
    const at = (speeds: number[]) =>
      buffers.flatMap((buffer) => speeds.map((speed) => ({ buffer, speed })));
    const bank = { ticks: at(voice.ticks), tocks: at(voice.tocks) };
    this.tickBanks.set(voice, bank);
    return bank;
  }

  private start(
    ctx: AudioContext,
    buffer: AudioBuffer,
    at: number,
    level: number,
    speed = 1,
  ): AudioBufferSourceNode | null {
    if (!this.output) return null;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    gain.gain.value = level;
    source.connect(gain).connect(this.output);
    source.start(at);
    return source;
  }

  private cue(ctx: AudioContext, cue: ChatSoundCue): Promise<AudioBuffer> {
    const attention = attentionSoundPreference.get();
    const sources =
      cue === "attention" && attention !== "style"
        ? [ATTENTION_SOURCES[attention]]
        : soundsIn(CUE_SOURCES[cue], soundStylePreference.get());
    const variant = nextVariant(sources.length, this.lastVariant.get(cue) ?? -1);
    this.lastVariant.set(cue, variant);
    const source = sources[variant]!;
    return typeof source === "string"
      ? this.file(ctx, source)
      : Promise.resolve(this.synthesized(ctx, source));
  }

  private synthesized(ctx: AudioContext, { sound, pitch, level }: Exclude<CueSource, string>) {
    const data = renderRadioSound(sound, pitch, ctx.sampleRate).map((sample) => sample * level);
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    return buffer;
  }

  private file(ctx: AudioContext, url: string): Promise<AudioBuffer> {
    let loading = this.cues.get(url);
    if (!loading) {
      loading = fetch(url)
        .then((response) => response.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes));
      // A failed load is tried again next time.
      loading.catch(() => this.cues.delete(url));
      this.cues.set(url, loading);
    }
    return loading;
  }

  /** Sounds made before the first gesture would all burst out at once when it comes. */
  private running(): AudioContext | null {
    if (!this.enabled) return null;
    const ctx = this.context();
    return ctx?.state === "running" ? ctx : null;
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === "undefined") return null;
    const ctx = new AudioContext();
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 5_000;
    lowpass.connect(ctx.destination);
    this.ctx = ctx;
    this.output = lowpass;
    return ctx;
  }
}

export const chatSounds = new ChatSounds();
