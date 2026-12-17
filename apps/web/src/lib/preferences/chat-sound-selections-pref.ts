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

type CustomSoundMix = {
  readonly id: string;
  readonly name: string;
  readonly sounds: Partial<Record<ChatSoundKind, readonly string[]>>;
  readonly muted?: readonly ChatSoundKind[];
};

const RESERVED_MIX_IDS = new Set(["retro", "all", "retroquake", "earlier", "custom"]);

function validKindIds(kind: ChatSoundKind, value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const valid = new Set(soundOptionsFor(kind).map((option) => option.id));
  return [
    ...new Set(
      value.filter((entry): entry is string => typeof entry === "string" && valid.has(entry)),
    ),
  ];
}

function parseDisabledChatSounds(raw: string | null): DisabledChatSounds {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: DisabledChatSounds = {};
    for (const kind of CHAT_SOUND_KINDS) {
      if (soundOptionsFor(kind).length <= 1) continue;
      const ids = validKindIds(kind, (parsed as Record<string, unknown>)[kind]);
      if (ids && ids.length > 0) out[kind] = ids;
    }
    return out;
  } catch {
    return {};
  }
}

function parseCustomSoundMixes(raw: string | null): readonly CustomSoundMix[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: CustomSoundMix[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const record = entry as Record<string, unknown>;
      const id = typeof record.id === "string" ? record.id.trim() : "";
      const name = typeof record.name === "string" ? record.name.trim() : "";
      if (!id || !name || RESERVED_MIX_IDS.has(id) || seen.has(id)) continue;
      const rawSounds =
        record.sounds && typeof record.sounds === "object" && !Array.isArray(record.sounds)
          ? (record.sounds as Record<string, unknown>)
          : {};
      const sounds: Partial<Record<ChatSoundKind, readonly string[]>> = {};
      for (const kind of CHAT_SOUND_KINDS) {
        const ids = validKindIds(kind, rawSounds[kind]);
        if (ids) sounds[kind] = ids;
      }
      const mutedRaw = Array.isArray(record.muted) ? record.muted : [];
      const mutedSet = new Set(
        mutedRaw.filter(
          (item): item is ChatSoundKind =>
            typeof item === "string" && (CHAT_SOUND_KINDS as readonly string[]).includes(item),
        ),
      );
      const muted = CHAT_SOUND_KINDS.filter((kind) => mutedSet.has(kind));
      seen.add(id);
      out.push({
        id,
        name,
        sounds,
        ...(muted.length > 0 ? { muted } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Sound option IDs explicitly turned off within each category on this device. */
export const disabledChatSoundsPreference = createStoredPreference<DisabledChatSounds>({
  key: "bondbot.disabledChatSounds",
  parse: parseDisabledChatSounds,
  serialize: (value) => (Object.keys(value).length > 0 ? JSON.stringify(value) : null),
});

/** Saved named custom sound mixes on this device. */
export const customSoundMixesPreference = createStoredPreference<readonly CustomSoundMix[]>({
  key: "bondbot.customSoundMixes",
  parse: parseCustomSoundMixes,
  serialize: (value) => (value.length > 0 ? JSON.stringify(value) : null),
});

/** ID of the saved custom mix currently selected (or being edited) on this device. */
export const activeCustomMixIdPreference = createStoredPreference<string | null>({
  key: "bondbot.activeCustomMixId",
  parse: (raw) => {
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  },
  serialize: (value) => (value ? value : null),
});

/** Sound IDs active for `kind` under the current style and per-sound toggles. */
export function activeSoundIds(
  kind: ChatSoundKind,
  style: SoundStyle = soundStylePreference.get(),
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
): readonly string[] {
  const inStyle = soundIdsInStyle(kind, style);
  if (soundOptionsFor(kind).length <= 1) return inStyle;
  const off = new Set(disabled[kind] ?? []);
  return inStyle.filter((id) => !off.has(id));
}

/** True when any sound in the active style is turned off individually. */
export function isSoundMixCustom(
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
): boolean {
  return CHAT_SOUND_KINDS.some((kind) => (disabled[kind]?.length ?? 0) > 0);
}

function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((id) => rightSet.has(id));
}

function doesCustomMixMatchCurrent(
  mix: CustomSoundMix,
  style: SoundStyle = soundStylePreference.get(),
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
  muted: readonly ChatSoundKind[] = mutedChatSoundsPreference.get(),
): boolean {
  if (!sameStringSet(muted, mix.muted ?? [])) return false;
  return CHAT_SOUND_KINDS.every((kind) =>
    sameStringSet(activeSoundIds(kind, style, disabled), mix.sounds[kind] ?? []),
  );
}

/** Returns the active saved custom mix when its sounds and mutes match current state. */
export function activeSavedCustomMix(
  mixes: readonly CustomSoundMix[] = customSoundMixesPreference.get(),
  activeMixId: string | null = activeCustomMixIdPreference.get(),
  style: SoundStyle = soundStylePreference.get(),
  disabled: DisabledChatSounds = disabledChatSoundsPreference.get(),
  muted: readonly ChatSoundKind[] = mutedChatSoundsPreference.get(),
): CustomSoundMix | null {
  if (!activeMixId) return null;
  const found = mixes.find((mix) => mix.id === activeMixId);
  if (!found) return null;
  return doesCustomMixMatchCurrent(found, style, disabled, muted) ? found : null;
}

/** Applies a whole-preset sound style and clears per-sound overrides. */
export function applySoundStylePreset(style: SoundStyle): void {
  soundStylePreference.set(style);
  disabledChatSoundsPreference.set({});
  attentionSoundPreference.set("style");
  activeCustomMixIdPreference.set(null);
}

/** Applies a saved custom sound mix across all categories. */
export function applyCustomSoundMix(mixId: string): boolean {
  const mix = customSoundMixesPreference.get().find((entry) => entry.id === mixId);
  if (!mix) return false;
  const nextDisabled: DisabledChatSounds = {};
  for (const kind of CHAT_SOUND_KINDS) {
    if (soundOptionsFor(kind).length <= 1) continue;
    const desired = new Set(mix.sounds[kind] ?? []);
    const off = soundOptionsFor(kind)
      .map((option) => option.id)
      .filter((id) => !desired.has(id));
    if (off.length > 0) nextDisabled[kind] = off;
  }
  soundStylePreference.set("all");
  disabledChatSoundsPreference.set(nextDisabled);
  mutedChatSoundsPreference.set(mix.muted ? [...mix.muted] : []);
  attentionSoundPreference.set("style");
  activeCustomMixIdPreference.set(mix.id);
  return true;
}

function nextCustomMixId(name: string, existing: readonly CustomSoundMix[]): string {
  const taken = new Set([...RESERVED_MIX_IDS, ...existing.map((mix) => mix.id)]);
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = slug ? `mix-${slug}` : "mix-custom";
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

/** Saves the current sound selections and category mutes as a named custom mix. */
export function saveCustomSoundMix(rawName: string, updateId?: string): CustomSoundMix {
  const existing = customSoundMixesPreference.get();
  const target = updateId ? existing.find((mix) => mix.id === updateId) : undefined;
  const name = rawName.trim() || target?.name || "Custom mix";
  const sounds: Partial<Record<ChatSoundKind, readonly string[]>> = {};
  for (const kind of CHAT_SOUND_KINDS) {
    sounds[kind] = [...activeSoundIds(kind)];
  }
  const muted = [...mutedChatSoundsPreference.get()];
  const saved: CustomSoundMix = {
    id: target ? target.id : nextCustomMixId(name, existing),
    name,
    sounds,
    ...(muted.length > 0 ? { muted } : {}),
  };
  const next = target
    ? existing.map((mix) => (mix.id === target.id ? saved : mix))
    : [...existing, saved];
  customSoundMixesPreference.set(next);
  attentionSoundPreference.set("style");
  activeCustomMixIdPreference.set(saved.id);
  return saved;
}

/** Removes a saved custom sound mix without altering the currently active sounds. */
export function deleteCustomSoundMix(mixId: string): void {
  const next = customSoundMixesPreference.get().filter((mix) => mix.id !== mixId);
  customSoundMixesPreference.set(next);
  if (activeCustomMixIdPreference.get() === mixId) {
    activeCustomMixIdPreference.set(null);
  }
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
