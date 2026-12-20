// Local addition (BondBot): per-bot single sound assignments and custom per-bot overrides.
import { soundOptionsFor } from "../sounds/sound-catalog";
import type { ChatSoundKind } from "./chat-sound-mutes-pref";
import { activeSoundIds } from "./chat-sound-selections-pref";
import { createStoredPreference } from "./stored-preference";

/** Sound categories scoped to individual bots (user keystrokes are device-wide). */
const BOT_SOUND_KINDS = [
  "sent",
  "thinking",
  "typing",
  "tools",
  "attention",
  "error",
] as const satisfies readonly ChatSoundKind[];

export type BotSoundKind = (typeof BOT_SOUND_KINDS)[number];
type BotSoundMap = Record<string, Partial<Record<BotSoundKind, string>>>;

const VALID_OPTION_IDS: Record<BotSoundKind, ReadonlySet<string>> = {
  sent: new Set(soundOptionsFor("sent").map((option) => option.id)),
  thinking: new Set(soundOptionsFor("thinking").map((option) => option.id)),
  typing: new Set(soundOptionsFor("typing").map((option) => option.id)),
  tools: new Set(soundOptionsFor("tools").map((option) => option.id)),
  attention: new Set(soundOptionsFor("attention").map((option) => option.id)),
  error: new Set(soundOptionsFor("error").map((option) => option.id)),
};

function isBotSoundKind(kind: ChatSoundKind): kind is BotSoundKind {
  return (BOT_SOUND_KINDS as readonly string[]).includes(kind);
}

function parseBotSoundMap(raw: string | null): BotSoundMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: BotSoundMap = {};
    for (const [botId, entry] of Object.entries(parsed)) {
      if (!botId || !entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const clean: Partial<Record<BotSoundKind, string>> = {};
      for (const kind of BOT_SOUND_KINDS) {
        const value = (entry as Record<string, unknown>)[kind];
        if (typeof value === "string" && VALID_OPTION_IDS[kind].has(value)) {
          clean[kind] = value;
        }
      }
      if (Object.keys(clean).length > 0) out[botId] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

function serializeBotSoundMap(value: BotSoundMap): string | null {
  return Object.keys(value).length > 0 ? JSON.stringify(value) : null;
}

/**
 * Auto-assigned unique sound per bot and category, remembered across sessions. The key is
 * versioned so new default sounds reach existing bots once (v2: round 12 vote, 2026-12-20).
 */
export const botSoundAssignmentsPreference = createStoredPreference<BotSoundMap>({
  key: "bondbot.botSoundAssignments.v2",
  parse: parseBotSoundMap,
  serialize: serializeBotSoundMap,
});

/** Explicit per-bot custom sound overrides set by the user in Bot Settings. */
export const botSoundOverridesPreference = createStoredPreference<BotSoundMap>({
  key: "bondbot.botSoundOverrides",
  parse: parseBotSoundMap,
  serialize: serializeBotSoundMap,
});

let knownLiveBotIds: string[] | null = null;

/** Clears the in-memory live bot list (for unit tests). */
export function resetLiveBotSoundScope(): void {
  knownLiveBotIds = null;
}

function peerBotIds(
  excludeBotId: string,
  assignments: BotSoundMap,
  overrides: BotSoundMap,
): string[] {
  const source =
    knownLiveBotIds !== null
      ? knownLiveBotIds
      : [...new Set([...Object.keys(assignments), ...Object.keys(overrides)])];
  return source.filter((id) => id !== excludeBotId);
}

function pickLeastUsedSound(
  botId: string,
  kind: BotSoundKind,
  activeIds: readonly string[],
  assignments: BotSoundMap,
  overrides: BotSoundMap,
): string {
  const counts = new Map<string, number>(activeIds.map((id) => [id, 0]));
  for (const peerId of peerBotIds(botId, assignments, overrides)) {
    const effective = overrides[peerId]?.[kind] ?? assignments[peerId]?.[kind];
    if (effective && counts.has(effective)) {
      counts.set(effective, (counts.get(effective) ?? 0) + 1);
    }
  }
  let chosen = activeIds[0]!;
  let minCount = counts.get(chosen) ?? 0;
  for (const id of activeIds) {
    const count = counts.get(id) ?? 0;
    if (count < minCount) {
      chosen = id;
      minCount = count;
    }
  }
  return chosen;
}

/**
 * Pure read-only preview of what `resolveBotSoundId` would pick for `(botId, kind)` without
 * mutating stored preferences (safe to call during React render).
 */
export function peekBotSoundId(
  botId: string,
  kind: ChatSoundKind,
  activeIds: readonly string[] = activeSoundIds(kind),
): string | null {
  if (!isBotSoundKind(kind)) return activeIds[0] ?? null;
  const overrides = botSoundOverridesPreference.get();
  const override = overrides[botId]?.[kind];
  if (override && VALID_OPTION_IDS[kind].has(override)) {
    return override;
  }
  if (activeIds.length === 0) return null;
  const activeSet = new Set(activeIds);
  const assignments = botSoundAssignmentsPreference.get();
  const existing = assignments[botId]?.[kind];
  if (existing && activeSet.has(existing)) {
    return existing;
  }
  return pickLeastUsedSound(botId, kind, activeIds, assignments, overrides);
}

/**
 * Resolves the single sound option ID for `(botId, kind)`, assigning and persisting one from
 * `activeIds` (least-used across active bots) if the bot has none or its old sound is no longer
 * in `activeIds`. Explicit per-bot overrides always win.
 */
export function resolveBotSoundId(
  botId: string,
  kind: ChatSoundKind,
  activeIds: readonly string[] = activeSoundIds(kind),
): string | null {
  if (!isBotSoundKind(kind)) return activeIds[0] ?? null;

  const overrides = botSoundOverridesPreference.get();
  const override = overrides[botId]?.[kind];
  if (override && VALID_OPTION_IDS[kind].has(override)) {
    return override;
  }

  if (activeIds.length === 0) return null;
  const activeSet = new Set(activeIds);
  const assignments = botSoundAssignmentsPreference.get();
  const existing = assignments[botId]?.[kind];
  if (existing && activeSet.has(existing)) {
    return existing;
  }

  const chosen = pickLeastUsedSound(botId, kind, activeIds, assignments, overrides);
  if (botId) {
    botSoundAssignmentsPreference.set({
      ...assignments,
      [botId]: { ...assignments[botId], [kind]: chosen },
    });
  }
  return chosen;
}

/**
 * Provisions unique per-action sounds for newly created bots in creation order.
 */
export function provisionBotSounds(botIds: readonly string[]): void {
  if (botIds.length === 0) return;
  if (knownLiveBotIds === null) {
    knownLiveBotIds = [...botIds];
  } else {
    const seen = new Set(knownLiveBotIds);
    for (const id of botIds) {
      if (!seen.has(id)) {
        knownLiveBotIds.push(id);
        seen.add(id);
      }
    }
  }
  assignMissingForBots(botIds);
}

/**
 * Synchronizes the live bot roster (ordered oldest-first) so every active bot has a stable,
 * uniquely distributed sound per category.
 */
export function syncLiveBotSounds(orderedBotIds: readonly string[]): void {
  knownLiveBotIds = [...orderedBotIds];
  assignMissingForBots(orderedBotIds);
}

function assignMissingForBots(botIds: readonly string[]): void {
  const overrides = botSoundOverridesPreference.get();
  const nextAssignments: BotSoundMap = { ...botSoundAssignmentsPreference.get() };
  let changed = false;

  for (const kind of BOT_SOUND_KINDS) {
    const activeIds = activeSoundIds(kind);
    if (activeIds.length === 0) continue;
    const activeSet = new Set(activeIds);
    for (const botId of botIds) {
      if (!botId) continue;
      if (overrides[botId]?.[kind]) continue;
      const current = nextAssignments[botId]?.[kind];
      if (current && activeSet.has(current)) continue;
      const chosen = pickLeastUsedSound(botId, kind, activeIds, nextAssignments, overrides);
      nextAssignments[botId] = { ...nextAssignments[botId], [kind]: chosen };
      changed = true;
    }
  }

  if (changed) {
    botSoundAssignmentsPreference.set(nextAssignments);
  }
}

/** Sets or clears an explicit per-bot sound override for one action category. */
export function setBotSoundOverride(
  botId: string,
  kind: BotSoundKind,
  optionId: string | null,
): void {
  const current = botSoundOverridesPreference.get();
  const botEntry = { ...current[botId] };
  if (optionId === null) {
    delete botEntry[kind];
  } else if (VALID_OPTION_IDS[kind].has(optionId)) {
    botEntry[kind] = optionId;
  } else {
    return;
  }
  const next = { ...current };
  if (Object.keys(botEntry).length > 0) next[botId] = botEntry;
  else delete next[botId];
  botSoundOverridesPreference.set(next);
}

/** Clears all per-bot custom sound overrides for `botId`, returning it to auto-assigned sounds. */
export function clearBotSoundOverrides(botId: string): void {
  const current = botSoundOverridesPreference.get();
  if (!(botId in current)) return;
  const next = { ...current };
  delete next[botId];
  botSoundOverridesPreference.set(next);
}
