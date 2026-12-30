import type { BondbotUpstreamUpdate } from "@rakazo/contracts";
import { compareBondbotSemver, RAKAZO_SIGNIFICANT_AHEAD_COMMITS } from "@rakazo/core";
import { createStoredPreference, readableLocalStorage } from "./stored-preference";

export const BONDBOT_SKIPPED_VERSION_KEY = "rakazo.bondbotSkippedVersion";
const BONDBOT_LAST_SEEN_VERSION_KEY = "rakazo.bondbotLastSeenVersion";
const BONDBOT_PENDING_UPDATE_FROM_KEY = "rakazo.bondbotPendingUpdateFrom";
const DESKTOP_LAST_SEEN_VERSION_KEY = "rakazo.desktopLastSeenVersion";
const DESKTOP_PENDING_UPDATE_FROM_KEY = "rakazo.desktopPendingUpdateFrom";
export const RAKAZO_UPSTREAM_DISMISSED_KEY = "rakazo.rakazoUpstreamDismissed";

const POST_UPDATE_TRACKING_KEYS = new Set([
  BONDBOT_LAST_SEEN_VERSION_KEY,
  BONDBOT_PENDING_UPDATE_FROM_KEY,
  DESKTOP_LAST_SEEN_VERSION_KEY,
  DESKTOP_PENDING_UPDATE_FROM_KEY,
]);

/**
 * Returns true when this browser already holds prior BondBot/Rakazo preferences in localStorage,
 * meaning a missing last-seen version came from an older build rather than a brand-new visit.
 */
export function hasPriorBondbotLocalState(): boolean {
  const storage = readableLocalStorage();
  if (!storage) return false;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || POST_UPDATE_TRACKING_KEYS.has(key)) continue;
      if (key.startsWith("rakazo.") || key.startsWith("rakazo:") || key.startsWith("rk:")) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export interface DismissedUpstreamMilestone {
  baseCommit: string;
  aheadBy: number;
  latestVersion: string | null;
}

function normalizeVersion(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim().replace(/^v/i, "");
  return trimmed || null;
}

export const bondbotSkippedVersionPreference = createStoredPreference<string | null>({
  key: BONDBOT_SKIPPED_VERSION_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

export const bondbotLastSeenVersionPreference = createStoredPreference<string | null>({
  key: BONDBOT_LAST_SEEN_VERSION_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

export const bondbotPendingUpdateFromPreference = createStoredPreference<string | null>({
  key: BONDBOT_PENDING_UPDATE_FROM_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

export const desktopLastSeenVersionPreference = createStoredPreference<string | null>({
  key: DESKTOP_LAST_SEEN_VERSION_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

export const desktopPendingUpdateFromPreference = createStoredPreference<string | null>({
  key: DESKTOP_PENDING_UPDATE_FROM_KEY,
  parse: normalizeVersion,
  serialize: normalizeVersion,
});

/**
 * Records the running version on a browser's first ever visit, before the app saves anything of its
 * own: later, those saved settings make a new browser look like one coming from an older build.
 */
export function recordFirstVisitVersion(current: string): void {
  if (bondbotLastSeenVersionPreference.get() === null && !hasPriorBondbotLocalState()) {
    bondbotLastSeenVersionPreference.set(current);
  }
}

type VersionChannelEvaluation =
  | { action: "none" }
  | { action: "sync" }
  | { action: "updated"; previousVersion: string | null; currentVersion: string };

/** Determine whether a single version channel (`web` or `desktop`) just moved onto a newer release. */
export function evaluateVersionChannel(input: {
  current: string | null;
  lastSeen: string | null;
  pendingFrom: string | null;
  hasPriorState?: boolean;
}): VersionChannelEvaluation {
  const current = normalizeVersion(input.current);
  if (!current) return { action: "none" };

  const lastSeen = normalizeVersion(input.lastSeen);
  const pendingFrom = normalizeVersion(input.pendingFrom);

  const baseline =
    pendingFrom && lastSeen
      ? compareBondbotSemver(pendingFrom, lastSeen) < 0
        ? pendingFrom
        : lastSeen
      : (lastSeen ?? pendingFrom);

  if (!baseline) {
    return input.hasPriorState
      ? { action: "updated", previousVersion: null, currentVersion: current }
      : { action: "sync" };
  }

  const diff = compareBondbotSemver(current, baseline);
  if (diff > 0) {
    return { action: "updated", previousVersion: baseline, currentVersion: current };
  }
  if (lastSeen && compareBondbotSemver(current, lastSeen) < 0) {
    return { action: "sync" };
  }
  return { action: "none" };
}

interface PostUpdateRange {
  previousVersion: string | null;
  currentVersion: string;
}

/** Combine web and desktop channel evaluations into a single post-update notice range when either updated. */
export function mergePostUpdateRanges(
  channels: readonly VersionChannelEvaluation[],
): PostUpdateRange | null {
  const updated = channels.filter(
    (item): item is Extract<VersionChannelEvaluation, { action: "updated" }> =>
      item.action === "updated",
  );
  if (updated.length === 0) return null;

  let currentVersion = updated[0]!.currentVersion;
  let previousVersion: string | null = updated[0]!.previousVersion;

  for (const entry of updated.slice(1)) {
    if (compareBondbotSemver(entry.currentVersion, currentVersion) > 0) {
      currentVersion = entry.currentVersion;
    }
    if (entry.previousVersion) {
      if (!previousVersion || compareBondbotSemver(entry.previousVersion, previousVersion) < 0) {
        previousVersion = entry.previousVersion;
      }
    }
  }

  return { previousVersion, currentVersion };
}

function parseDismissedUpstream(raw: string | null): DismissedUpstreamMilestone | null {
  if (!raw) return null;
  const parts = raw.split("|");
  const baseCommit = parts[0]?.trim();
  const aheadBy = Number(parts[1]);
  if (!baseCommit || !Number.isFinite(aheadBy) || aheadBy < 0) return null;
  return {
    baseCommit,
    aheadBy: Math.floor(aheadBy),
    latestVersion: normalizeVersion(parts[2]),
  };
}

function serializeDismissedUpstream(value: DismissedUpstreamMilestone | null): string | null {
  if (!value) return null;
  return `${value.baseCommit}|${Math.max(0, Math.floor(value.aheadBy))}|${value.latestVersion ?? ""}`;
}

export const rakazoUpstreamDismissedPreference =
  createStoredPreference<DismissedUpstreamMilestone | null>({
    key: RAKAZO_UPSTREAM_DISMISSED_KEY,
    parse: parseDismissedUpstream,
    serialize: serializeDismissedUpstream,
  });

/**
 * Returns true when the admin already dismissed this upstream Rakazo milestone and another
 * significant batch of commits has not landed since.
 */
export function isUpstreamNoticeDismissed(
  upstream: BondbotUpstreamUpdate | null | undefined,
  dismissed: DismissedUpstreamMilestone | null,
): boolean {
  if (!upstream || !dismissed) return false;
  if (dismissed.baseCommit !== upstream.baseCommit) return false;
  return upstream.aheadBy < dismissed.aheadBy + RAKAZO_SIGNIFICANT_AHEAD_COMMITS;
}
