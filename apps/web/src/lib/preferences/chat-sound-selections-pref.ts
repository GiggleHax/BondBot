// Local addition (BondBot): per-category sound selections that let a person toggle or mix sounds.
import { soundIdsInStyle, soundOptionsFor } from "../sounds/sound-catalog";
import type { SoundStyle } from "../sounds/sound-styles";
import { attentionSoundPreference } from "./attention-sound-pref";
import type { ChatSoundKind } from "./chat-sound-mutes-pref";
import {
  CHAT_SOUND_KINDS,
  mutedChatSoundsPreference,
  setChatSoundMuted,
} from "./chat-sound-mutes-pref";
import { soundStylePreference } from "./sound-style-pref";
import { createStoredPreference } from "./stored-preference";

type DisabledChatSounds = Partial<Record<ChatSoundKind, readonly string[]>>;

function parseDisabledChatSounds(raw: string | null): DisabledChatSounds {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: DisabledChatSounds = {};
    for (const kind of CHAT_SOUND_KINDS) {
      const value = (parsed as Record<string, unknown>)[kind];
      if (!Array.isArray(value)) continue;
      const valid = new Set(soundOptionsFor(kind).map((option) => option.id));
      const ids = [
        ...new Set(
          value.filter((entry): entry is string => typeof entry === "string" && valid.has(entry)),
        ),
      ];
      if (ids.length > 0) out[kind] = ids;
    }
    return out;
  } catch {
    return {};
  }
}

/** Sound option IDs explicitly turned off within each category on this device. */
export const disabledChatSoundsPreference = createStoredPreference<DisabledChatSounds>({
  key: "bondbot.disabledChatSounds",
  parse: parseDisabledChatSounds,
  serialize: (value) => (Object.keys(value).length > 0 ? JSON.stringify(value) : null),
});

/** Sound IDs active for `kind` under the current style and per-sound toggles. */
export function activeSoundIds(
  kind: ChatSoundKind,
  style: SoundStyle = soundStylePreference.get(),
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
): readonly string[] {
  const inStyle = soundIdsInStyle(kind, style);
  const off = new Set(disabled[kind] ?? []);
  return inStyle.filter((id) => !off.has(id));
}

/** True when any sound in the active style is turned off individually. */
export function isSoundMixCustom(
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
): boolean {
  return CHAT_SOUND_KINDS.some((kind) => (disabled[kind]?.length ?? 0) > 0);
}

/** Applies a whole-preset sound style and clears per-sound overrides. */
export function applySoundStylePreset(style: SoundStyle): void {
  soundStylePreference.set(style);
  disabledChatSoundsPreference.set({});
  attentionSoundPreference.set("style");
}

function writeCategoryEnabledIds(kind: ChatSoundKind, desiredIds: ReadonlySet<string>): void {
  const style = soundStylePreference.get();
  const currentDisabled = disabledChatSoundsPreference.get();
  const inStyle = new Set(soundIdsInStyle(kind, style));
  const needsAllStyle = [...desiredIds].some((id) => !inStyle.has(id));

  if (needsAllStyle && style !== "all") {
    // Switching to "all" so the mixed-in sound is eligible, while keeping other categories at
    // whatever sounds they already had enabled under the previous preset.
    const nextDisabled: DisabledChatSounds = {};
    for (const other of CHAT_SOUND_KINDS) {
      if (other === kind) continue;
      const active = new Set(activeSoundIds(other, style, currentDisabled));
      const off = soundOptionsFor(other)
        .map((option) => option.id)
        .filter((id) => !active.has(id));
      if (off.length > 0) nextDisabled[other] = off;
    }
    const kindOff = soundOptionsFor(kind)
      .map((option) => option.id)
      .filter((id) => !desiredIds.has(id));
    if (kindOff.length > 0) nextDisabled[kind] = kindOff;
    soundStylePreference.set("all");
    disabledChatSoundsPreference.set(nextDisabled);
    return;
  }

  const nextDisabled: DisabledChatSounds = { ...currentDisabled };
  const off = soundIdsInStyle(kind, style).filter((id) => !desiredIds.has(id));
  if (off.length > 0) nextDisabled[kind] = off;
  else delete nextDisabled[kind];
  disabledChatSoundsPreference.set(nextDisabled);
}

/** Toggles one sound option inside `kind`; turning off the last sound mutes the category. */
export function toggleSoundOption(kind: ChatSoundKind, optionId: string): boolean {
  const muted = mutedChatSoundsPreference.get().includes(kind);
  const current = muted ? new Set<string>() : new Set(activeSoundIds(kind));
  const next = new Set(current);
  const turningOn = !next.has(optionId);
  if (turningOn) next.add(optionId);
  else next.delete(optionId);

  if (kind === "attention") attentionSoundPreference.set("style");

  if (next.size === 0) {
    setChatSoundMuted(kind, true);
    const nextDisabled = { ...disabledChatSoundsPreference.get() };
    delete nextDisabled[kind];
    disabledChatSoundsPreference.set(nextDisabled);
    return false;
  }

  if (muted) setChatSoundMuted(kind, false);
  writeCategoryEnabledIds(kind, next);
  return turningOn;
}

/** Enables every sound option in `kind`, or narrows to the first sound. */
export function selectAllSoundOptions(kind: ChatSoundKind, all: boolean): void {
  const options = soundOptionsFor(kind);
  const desired = all
    ? new Set(options.map((option) => option.id))
    : new Set(options[0] ? [options[0].id] : []);
  if (kind === "attention") attentionSoundPreference.set("style");
  setChatSoundMuted(kind, false);
  writeCategoryEnabledIds(kind, desired);
}
