import type { ComputerEvent } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { hasUnseenFailure, markSeen, readSeen, seenKey } from "./computer-log-seen";

const throwingStorage = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function event(kind: ComputerEvent["kind"], at: string): ComputerEvent {
  return {
    id: `event-${kind}-${at}`,
    computerId: "computer-1",
    botId: null,
    name: "Ada",
    mode: "team",
    operationId: "op-1",
    kind,
    action: "update",
    stage: null,
    reason: kind === "failed" ? "unknown" : null,
    at,
  };
}

describe("computer log seen marker", () => {
  it("keys the marker by user and space", () => {
    expect(seenKey("u1", "s1")).toBe("rakazo:computer-log-seen:u1:s1");
  });

  it("stores the newest loaded failure's server time, never an older one", () => {
    const storage = memoryStorage();
    const older = event("failed", "2026-12-15T10:00:00.000Z");
    const newer = event("failed", "2026-12-15T11:00:00.000Z");
    const later = event("completed", "2026-12-15T12:00:00.000Z");
    expect(readSeen("round-trip", storage)).toBe(0);

    markSeen("round-trip", [later, newer, older], storage);
    expect(readSeen("round-trip", storage)).toBe(Date.parse(newer.at));
    expect(hasUnseenFailure([newer, older], readSeen("round-trip", storage))).toBe(false);

    markSeen("round-trip", [older], storage);
    expect(readSeen("round-trip", storage)).toBe(Date.parse(newer.at));
  });

  it("stores nothing when no failure is loaded", () => {
    const storage = memoryStorage();
    markSeen("no-failure", [event("completed", "2026-12-15T10:00:00.000Z")], storage);
    expect(storage.values.size).toBe(0);
    expect(readSeen("no-failure", storage)).toBe(0);
  });

  it("flags a failure newer than the one last seen", () => {
    const storage = memoryStorage();
    const seen = event("failed", "2026-12-15T10:00:00.000Z");
    markSeen("newer", [seen], storage);
    const next = event("failed", "2026-12-15T10:00:00.001Z");
    expect(hasUnseenFailure([next, seen], readSeen("newer", storage))).toBe(true);
    expect(hasUnseenFailure([event("completed", next.at)], 0)).toBe(false);
  });

  it("clears the marker for the session when storage is blocked", () => {
    const failed = event("failed", "2026-12-15T10:00:00.000Z");
    expect(hasUnseenFailure([failed], readSeen("blocked", throwingStorage))).toBe(true);
    expect(() => markSeen("blocked", [failed], throwingStorage)).not.toThrow();
    expect(hasUnseenFailure([failed], readSeen("blocked", throwingStorage))).toBe(false);
  });
});
