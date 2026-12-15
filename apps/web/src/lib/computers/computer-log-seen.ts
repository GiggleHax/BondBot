import type { ComputerEvent } from "@rakazo/contracts";

type SeenStorage = Pick<Storage, "getItem" | "setItem">;

export function seenKey(userId: string, spaceId: string): string {
  return `rakazo:computer-log-seen:${userId}:${spaceId}`;
}

/** When the person last opened the log, in ms; 0 when nothing is stored or storage is blocked. */
export function readSeen(key: string, storage?: SeenStorage): number {
  try {
    const value = Number((storage ?? globalThis.localStorage).getItem(key));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function writeSeen(key: string, at: number, storage?: SeenStorage): void {
  try {
    (storage ?? globalThis.localStorage).setItem(key, String(at));
  } catch {
    // Blocked storage: the marker just shows again next visit.
  }
}

export function hasUnseenFailure(events: readonly ComputerEvent[], seenAt: number): boolean {
  return events.some((event) => event.kind === "failed" && Date.parse(event.at) > seenAt);
}
