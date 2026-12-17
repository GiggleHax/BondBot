import type { ProductEvent } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { attentionSoundPreference } from "../preferences/attention-sound-pref";
import type { BotSoundKind } from "../preferences/bot-sound-assignments-pref";
import {
  botSoundOverridesPreference,
  resolveBotSoundId,
} from "../preferences/bot-sound-assignments-pref";
import type { ChatSoundKind } from "../preferences/chat-sound-mutes-pref";
import { mutedChatSoundsPreference } from "../preferences/chat-sound-mutes-pref";
import { activeSoundIds } from "../preferences/chat-sound-selections-pref";
import { soundStylePreference } from "../preferences/sound-style-pref";
import attentionUrl from "./assets/attention.m4a";
import dungeonMessageUrl from "./assets/dungeon-message.m4a";
import errorUrl from "./assets/error.m4a";
import type { AttentionSoundId } from "./attention-sounds";
import type { ChatSoundCue, StreamedChars } from "./chat-sound-events";
import { chatSoundFor } from "./chat-sound-events";
import { FIRST_CONTACT, renderRadioSound } from "./radio-sounds";
import type { CueSource } from "./sound-catalog";
import { CUE_OPTIONS, VOICE_BY_KIND } from "./sound-catalog";
import { soundsIn } from "./sound-styles";
import type { TickPace, TickState } from "./tick-plan";
import { idleTicks, nextVariant, planTicks, THINKING_PACE, TYPING_PACE } from "./tick-plan";
import type { RecordedVoice, TickVoice } from "./tick-voices";
import { renderVoice } from "./tick-voices";

const ATTENTION_SOURCES: Record<Exclude<AttentionSoundId, "style">, CueSource> = {
  "dungeon-message": dungeonMessageUrl,
  "first-contact": { sound: FIRST_CONTACT, pitch: 330, level: 0.083 },
  error: errorUrl,
  chime: attentionUrl,
};

const CUE_KINDS: Record<ChatSoundCue, BotSoundKind> = {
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

const allVoicesFor = (kind: TickKind) => soundsIn(VOICE_BY_KIND[kind], "all");

/** The voices currently active for `kind` under the chosen style and per-sound toggles. */
const voicesFor = (kind: TickKind) => {
  const active = new Set(activeSoundIds(kind));
  return allVoicesFor(kind).filter((voice) => active.has(voice.id));
};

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
type TickStream = { state: TickState; tock: boolean };

class ChatSounds {
  private enabled = false;
  private ctx: AudioContext | null = null;
  private output: AudioNode | null = null;
  private cues = new Map<string, Promise<AudioBuffer>>();
  private lastKey = Number.NEGATIVE_INFINITY;
  private lastVariant = new Map<string, number>();
  private tickBanks = new Map<TickVoice, TickBank>();
  private recordedLoads = new Map<RecordedVoice, Promise<TickBank>>();
  private synthBuffers = new Map<string, AudioBuffer>();
  /** Each bot's thinking and typing tick on their own, even when two bots stream at once. */
  private tickStreams = new Map<string, TickStream>();
  private lastPlayed = new Map<string, number>();
  private previewSources: AudioBufferSourceNode[] = [];
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewToken = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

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
    return this.playPreviewCue(cue, this.cueSources(cue, true));
  }

  /** Auditions one specific cue option (for dropdown hover/selection preview). */
  async previewCueOption(cue: ChatSoundCue, optionId: string): Promise<number> {
    const option = CUE_OPTIONS[cue].find((entry) => entry.id === optionId);
    const sources = option ? option.sources : this.cueSources(cue, true);
    return this.playPreviewCue(cue, sources, `${cue}:${optionId}`);
  }

  private async playPreviewCue(
    cue: ChatSoundCue,
    sources: readonly CueSource[],
    variantKey: string = cue,
  ): Promise<number> {
    this.stopPreview();
    if (sources.length === 0) return 0;
    const token = this.previewToken;
    const ctx = await this.resumeForPreview();
    if (!ctx || token !== this.previewToken) return 0;
    const buffer = await this.loadSource(ctx, sources, variantKey);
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
    if ("cue" in sound) this.play(sound.cue, event.threadId, event.botId);
    else {
      this.streamed(event.botId, "thinking", sound.streamed.thinking);
      this.streamed(event.botId, "typing", sound.streamed.typing);
    }
  }

  play(cue: ChatSoundCue, threadId: string, botId?: string) {
    const ctx = this.running();
    if (!ctx || muted(CUE_KINDS[cue])) return;
    const scopeId = botId || threadId;
    const sources = this.cueSourcesForBot(cue, scopeId);
    if (sources.length === 0) return;
    const key = `${threadId}:${cue}`;
    const now = Date.now();
    if (now - (this.lastPlayed.get(key) ?? Number.NEGATIVE_INFINITY) < REPEAT_MS[cue]) return;
    this.lastPlayed.set(key, now);
    void bestEffort(
      "play chat sound",
      this.loadSource(ctx, sources, `${scopeId}:${cue}`).then((buffer) =>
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
    if (voices.length === 0) return;
    const pick = nextVariant(voices.length, this.lastVariant.get("keys") ?? -1);
    this.lastVariant.set("keys", pick);
    const voice = voices[pick]!;
    this.lastKey = now;
    this.tick(ctx, voice, data === null || data === " ", now);
  }

  private streamed(botId: string, kind: keyof StreamedChars, chars: number) {
    if (chars <= 0) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const ctx = this.running();
    if (!ctx || muted(kind)) return;
    const assignedId = resolveBotSoundId(botId, kind, activeSoundIds(kind));
    if (!assignedId) return;
    const voice = allVoicesFor(kind).find((entry) => entry.id === assignedId);
    if (!voice) return;
    const key = `${botId}:${kind}`;
    const stream = this.tickStreams.get(key) ?? { state: idleTicks, tock: false };
    const now = ctx.currentTime;
    const planned = planTicks(chars, now, stream.state, PACES[kind]);
    stream.state = planned.state;
    this.tickStreams.set(key, stream);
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

  private recordedBank(ctx: AudioContext, voice: RecordedVoice): Promise<TickBank> {
    const cached = this.tickBanks.get(voice);
    if (cached) return Promise.resolve(cached);
    const pending = this.recordedLoads.get(voice);
    if (pending) return pending;
    const load = (async () => {
      const recording = await this.file(ctx, voice.url);
      const ready = this.tickBanks.get(voice);
      if (ready) return ready;
      const size = Math.round(voice.length * recording.sampleRate);
      const samples = recording.getChannelData(0);
      const count = Math.max(1, Math.floor(samples.length / size));
      const buffers = Array.from({ length: count }, (_, i) => {
        const chunk = samples.subarray(i * size, Math.min(samples.length, (i + 1) * size));
        const buffer = ctx.createBuffer(1, chunk.length, recording.sampleRate);
        buffer.copyToChannel(chunk, 0);
        return buffer;
      });
      const at = (speeds: number[]) =>
        buffers.flatMap((buffer) => speeds.map((speed) => ({ buffer, speed })));
      const bank = { ticks: at(voice.ticks), tocks: at(voice.tocks) };
      this.tickBanks.set(voice, bank);
      return bank;
    })();
    this.recordedLoads.set(voice, load);
    void load.finally(() => {
      if (this.recordedLoads.get(voice) === load) this.recordedLoads.delete(voice);
    });
    return load;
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
    source.onended = () => {
      source.disconnect?.();
      gain.disconnect?.();
    };
    source.start(at);
    return source;
  }

  private cueSourcesForBot(cue: ChatSoundCue, scopeId: string): readonly CueSource[] {
    const kind = CUE_KINDS[cue];
    const override = botSoundOverridesPreference.get()[scopeId]?.[kind];
    if (override) {
      return CUE_OPTIONS[cue].find((option) => option.id === override)?.sources ?? [];
    }
    const attention = attentionSoundPreference.get();
    if (cue === "attention" && attention !== "style") {
      return [ATTENTION_SOURCES[attention]];
    }
    const assignedId = resolveBotSoundId(scopeId, kind, activeSoundIds(kind));
    if (!assignedId) return [];
    return CUE_OPTIONS[cue].find((option) => option.id === assignedId)?.sources ?? [];
  }

  private cueSources(cue: ChatSoundCue, fallbackForPreview: boolean): readonly CueSource[] {
    const attention = attentionSoundPreference.get();
    if (cue === "attention" && attention !== "style") {
      return [ATTENTION_SOURCES[attention]];
    }
    const active = new Set(activeSoundIds(CUE_KINDS[cue]));
    const selected = CUE_OPTIONS[cue]
      .filter((option) => active.has(option.id))
      .flatMap((option) => option.sources);
    if (selected.length > 0 || !fallbackForPreview) return selected;
    const style = soundStylePreference.get();
    const byStyle = CUE_OPTIONS[cue]
      .filter((option) => style === "all" || option.styles.includes(style))
      .flatMap((option) => option.sources);
    return byStyle.length > 0 ? byStyle : (CUE_OPTIONS[cue][0]?.sources ?? []);
  }

  private loadSource(
    ctx: AudioContext,
    sources: readonly CueSource[],
    variantKey: string,
  ): Promise<AudioBuffer> {
    const variant = nextVariant(sources.length, this.lastVariant.get(variantKey) ?? -1);
    this.lastVariant.set(variantKey, variant);
    const source = sources[variant]!;
    return typeof source === "string"
      ? this.file(ctx, source)
      : Promise.resolve(this.synthesized(ctx, source));
  }

  private synthesized(ctx: AudioContext, { sound, pitch, level }: Exclude<CueSource, string>) {
    const cacheKey = `${sound.name ?? "radio"}:${pitch}:${level}:${ctx.sampleRate}`;
    const cached = this.synthBuffers.get(cacheKey);
    if (cached) return cached;
    const data = renderRadioSound(sound, pitch, ctx.sampleRate);
    for (let i = 0; i < data.length; i += 1) data[i] = data[i]! * level;
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    this.synthBuffers.set(cacheKey, buffer);
    return buffer;
  }

  private file(ctx: AudioContext, url: string): Promise<AudioBuffer> {
    let loading = this.cues.get(url);
    if (!loading) {
      loading = fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error(`Failed to fetch sound (${response.status})`);
          return response.arrayBuffer();
        })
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
