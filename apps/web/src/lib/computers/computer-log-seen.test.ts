import type { ComputerEvent } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { hasUnseenFailure, readSeen, seenKey, writeSeen } from "./computer-log-seen";

const throwingStorage = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
};

function failure(at: string): ComputerEvent {
  return {
    id: "event-1",
    computerId: "computer-1",
    botId: null,
    name: "Ada",
    mode: "team",
    operationId: "op-1",
    kind: "failed",
    action: "update",
    stage: null,
    reason: "unknown",
    at,
  };
}

describe("computer log seen marker", () => {
  it("keys the marker by user and space", () => {
    expect(seenKey("u1", "s1")).toBe("rakazo:computer-log-seen:u1:s1");
  });

  it("round-trips through storage and treats blocked storage as nothing seen", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(readSeen("k", storage)).toBe(0);
    writeSeen("k", 1234, storage);
    expect(readSeen("k", storage)).toBe(1234);

    expect(readSeen("k", throwingStorage)).toBe(0);
    expect(() => writeSeen("k", 1, throwingStorage)).not.toThrow();
  });

  it("flags only failures newer than the marker, and every failure when storage is blocked", () => {
    const failed = failure("2026-12-15T10:00:00.000Z");
    const at = Date.parse(failed.at);
    expect(hasUnseenFailure([failed], at - 1)).toBe(true);
    expect(hasUnseenFailure([failed], at)).toBe(false);
    expect(hasUnseenFailure([{ ...failed, kind: "completed" }], 0)).toBe(false);
    expect(hasUnseenFailure([failed], readSeen("k", throwingStorage))).toBe(true);
  });
});
