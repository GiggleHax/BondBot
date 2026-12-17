// Local addition (BondBot): unified catalog of every sound option per category.
import type { ChatSoundKind } from "../preferences/chat-sound-mutes-pref";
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
import type { ChatSoundCue } from "./chat-sound-events";
import type { RadioSound } from "./radio-sounds";
import { DATA_FROM_NOWHERE, FIRST_CONTACT } from "./radio-sounds";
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

export const CUE_OPTIONS: Record<ChatSoundCue, readonly CueOption[]> = {
  sent: [
    {
      id: "terminal-confirm",
      name: "Terminal confirm",
      styles: ["retro"],
      sources: [terminalConfirmUrl],
    },
    {
      id: "shotgun-pump",
      name: "Shotgun pump",
      styles: ["retroquake"],
      sources: [shotgunPumpUrl],
    },
    {
      id: "original-sent",
      name: "Original chimes (1-4)",
      styles: ["earlier"],
      sources: [sentUrl, sentUrl2, sentUrl3, sentUrl4],
    },
  ],
  working: [
    {
      id: "data-from-nowhere",
      name: "Data from nowhere",
      styles: ["retro", "earlier"],
      sources: [{ sound: DATA_FROM_NOWHERE, pitch: 330, level: 0.05 }],
    },
    {
      id: "base-computer",
      name: "Base computer hum",
      styles: ["retroquake"],
      sources: [baseComputerUrl],
    },
    { id: "computing", name: "Computing", styles: ["earlier"], sources: [computingUrl] },
    {
      id: "original-working",
      name: "Original working (1-4)",
      styles: ["earlier"],
      sources: [workingUrl, workingUrl2, workingUrl3, workingUrl4],
    },
  ],
  attention: [
    {
      id: "dungeon-message",
      name: "Dungeon message",
      styles: ["retro", "earlier"],
      sources: [dungeonMessageUrl],
    },
    {
      id: "secret-area",
      name: "Secret area",
      styles: ["retroquake"],
      sources: [secretAreaUrl],
    },
    {
      id: "first-contact",
      name: "First contact",
      styles: ["earlier"],
      sources: [{ sound: FIRST_CONTACT, pitch: 330, level: 0.083 }],
    },
    {
      id: "original-chime",
      name: "Original chime",
      styles: ["earlier"],
      sources: [attentionUrl],
    },
  ],
  error: [
    {
      id: "original-error",
      name: "Original alert",
      styles: ["retro", "earlier"],
      sources: [errorUrl],
    },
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

const STYLE_ORDER: readonly BaseSoundStyle[] = ["retro", "retroquake", "earlier"];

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
