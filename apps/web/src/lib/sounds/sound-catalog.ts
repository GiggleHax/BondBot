// Local addition (BondBot): unified catalog of every sound option per category.
import type { ChatSoundKind } from "../preferences/chat-sound-mutes-pref";
import baseComputerUrl from "./assets/base-computer.m4a";
import contactUrl from "./assets/contact.m4a";
import dataBurstUrl from "./assets/data-burst.m4a";
import dimArpDownUrl from "./assets/dim-arp-down.m4a";
import packetDownUrl from "./assets/packet-down.m4a";
import painGruntUrl from "./assets/pain-grunt.m4a";
import robotAckUrl from "./assets/robot-ack.m4a";
import robotHelloUrl from "./assets/robot-hello.m4a";
import secretAreaUrl from "./assets/secret-area.m4a";
import shotgunPumpUrl from "./assets/shotgun-pump.m4a";
import signalBlipUrl from "./assets/signal-blip.m4a";
import type { ChatSoundCue } from "./chat-sound-events";
import type { RadioSound } from "./radio-sounds";
import type { SoundStyle, StyledSounds } from "./sound-styles";
import { soundsIn } from "./sound-styles";
import type { TickVoice } from "./tick-voices";
import { KEY_VOICES, THINKING_VOICES, TYPING_VOICES } from "./tick-voices";

/** A sound file, or one synthesized afresh each time it plays. `level` is its peak before the cue's. */
export type CueSource = string | { sound: RadioSound; pitch: number; level: number };

export type BaseSoundStyle = Exclude<SoundStyle, "all">;

type CueOption = {
  readonly id: string;
  readonly name: string;
  readonly styles: readonly BaseSoundStyle[];
  readonly sources: readonly CueSource[];
};

export type SoundOption = {
  readonly id: string;
  readonly name: string;
  readonly styles: readonly BaseSoundStyle[];
};

/** Picked in the round 12 vote (2026-12-20); each style lists its default first. RetroQuake is left as it was. */
export const CUE_OPTIONS: Record<ChatSoundCue, readonly CueOption[]> = {
  sent: [
    { id: "data-burst", name: "Data burst", styles: ["retro"], sources: [dataBurstUrl] },
    { id: "robot-ack", name: "Robot ack", styles: ["retro"], sources: [robotAckUrl] },
    { id: "packet-down", name: "Packet down", styles: ["retro"], sources: [packetDownUrl] },
    {
      id: "shotgun-pump",
      name: "Shotgun pump",
      styles: ["retroquake"],
      sources: [shotgunPumpUrl],
    },
  ],
  working: [
    { id: "signal-blip", name: "Signal blip", styles: ["retro"], sources: [signalBlipUrl] },
    {
      id: "base-computer",
      name: "Base computer hum",
      styles: ["retroquake"],
      sources: [baseComputerUrl],
    },
  ],
  attention: [
    { id: "robot-hello", name: "Robot hello", styles: ["retro"], sources: [robotHelloUrl] },
    { id: "contact", name: "Contact", styles: ["retro"], sources: [contactUrl] },
    {
      id: "secret-area",
      name: "Secret area",
      styles: ["retroquake"],
      sources: [secretAreaUrl],
    },
  ],
  error: [
    { id: "dim-arp-down", name: "Dim arp down", styles: ["retro"], sources: [dimArpDownUrl] },
    { id: "pain-grunt", name: "Pain grunt", styles: ["retroquake"], sources: [painGruntUrl] },
  ],
};

export const CUE_BY_KIND: Record<
  Exclude<ChatSoundKind, "keys" | "thinking" | "typing">,
  ChatSoundCue
> = {
  sent: "sent",
  tools: "working",
  attention: "attention",
  error: "error",
};

export const VOICE_BY_KIND: Record<"keys" | "thinking" | "typing", StyledSounds<TickVoice>> = {
  keys: KEY_VOICES,
  thinking: THINKING_VOICES,
  typing: TYPING_VOICES,
};

const STYLE_ORDER: readonly BaseSoundStyle[] = ["retro", "retroquake"];

function voiceOptions(voices: StyledSounds<TickVoice>): readonly SoundOption[] {
  return soundsIn(voices, "all").map((voice) => ({
    id: voice.id,
    name: voice.name,
    styles: STYLE_ORDER.filter((style) => voices[style].some((entry) => entry.id === voice.id)),
  }));
}

const SOUND_OPTIONS_BY_KIND: Record<ChatSoundKind, readonly SoundOption[]> = {
  sent: CUE_OPTIONS.sent,
  keys: voiceOptions(KEY_VOICES),
  thinking: voiceOptions(THINKING_VOICES),
  typing: voiceOptions(TYPING_VOICES),
  tools: CUE_OPTIONS.working,
  attention: CUE_OPTIONS.attention,
  error: CUE_OPTIONS.error,
};

/** Every selectable sound option in a category across all styles. */
export function soundOptionsFor(kind: ChatSoundKind): readonly SoundOption[] {
  return SOUND_OPTIONS_BY_KIND[kind];
}

/** Sound option IDs belonging to a style preset in a category. */
export function soundIdsInStyle(kind: ChatSoundKind, style: SoundStyle): readonly string[] {
  const options = SOUND_OPTIONS_BY_KIND[kind];
  if (style === "all") return options.map((option) => option.id);
  return options.filter((option) => option.styles.includes(style)).map((option) => option.id);
}
