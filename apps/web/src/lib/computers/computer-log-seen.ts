import type { ComputerEvent } from "@rakazo/contracts";

type SeenStorage = Pick<Storage, "getItem" | "setItem">;

/** What this tab has seen, so the marker clears for the session even when storage is blocked. */
const seenThisSession = new Map<string, number>();

export function seenKey(userId: string, spaceId: string): string {
  return `rakazo:computer-log-seen:${userId}:${spaceId}`;
}

/** The server time of the newest failure the person has seen, in ms; 0 when none. */
export function readSeen(key: string, storage?: SeenStorage): number {
  const session = seenThisSession.get(key) ?? 0;
  try {
    const value = Number((storage ?? globalThis.localStorage).getItem(key));
    return Number.isFinite(value) && value > session ? value : session;
  } catch {
    return session;
  }
}

/**
 * Marks every failure among `events` as seen. It stores the newest failure's own server time, so a
 * browser clock that is off neither keeps the marker on nor hides a later failure.
 */
export function markSeen(
  key: string,
  events: readonly ComputerEvent[],
  storage?: SeenStorage,
): void {
  const newest = Math.max(
    0,
    ...events.filter((event) => event.kind === "failed").map((event) => Date.parse(event.at) || 0),
  );
  if (newest === 0) return;
  const at = Math.max(newest, readSeen(key, storage));
  seenThisSession.set(key, at);
  try {
    (storage ?? globalThis.localStorage).setItem(key, String(at));
  } catch {
    // Blocked storage: the marker stays cleared for this session only.
  }
}

export function hasUnseenFailure(events: readonly ComputerEvent[], seenAt: number): boolean {
  return events.some((event) => event.kind === "failed" && Date.parse(event.at) > seenAt);
}
