import type { ComputerEvent } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { LogOperation } from "./computer-log";
import { formatElapsed, groupLog } from "./computer-log";

let counter = 0;
function event(
  overrides: Partial<ComputerEvent> & Pick<ComputerEvent, "kind" | "at">,
): ComputerEvent {
  counter++;
  return {
    id: `event-${counter}`,
    computerId: "computer-1",
    botId: "bot-1",
    name: "Ada",
    mode: "dedicated",
    operationId: "op-1",
    action: "update",
    stage: null,
    reason: null,
    ...overrides,
  };
}

const never = () => false;
const second = (n: number) => new Date(Date.UTC(2026, 11, 15, 10, 0, n)).toISOString();

function only(entries: ReturnType<typeof groupLog>): LogOperation {
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  if (!entry || "kind" in entry) throw new Error("expected an operation");
  return entry;
}

describe("groupLog", () => {
  it("groups a completed update with a duration per step", () => {
    const events = [
      event({ kind: "completed", at: second(40) }),
      event({ kind: "stage_entered", stage: "reconnecting", at: second(35) }),
      event({ kind: "stage_entered", stage: "restoring", at: second(30) }),
      event({ kind: "stage_entered", stage: "recreating", at: second(20) }),
      event({ kind: "stage_entered", stage: "saving", at: second(10) }),
      event({ kind: "stage_entered", stage: "preparing", at: second(5) }),
      event({ kind: "started", at: second(0) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.status).toBe("completed");
    expect(operation.startedAt).toBe(second(0));
    expect(operation.endedAt).toBe(second(40));
    expect(operation.totalSteps).toBe(5);
    expect(operation.failure).toBeNull();
    expect(operation.steps.map((step) => [step.stage, step.durationMs, step.state])).toEqual([
      ["preparing", 5000, "done"],
      ["saving", 10000, "done"],
      ["recreating", 10000, "done"],
      ["restoring", 5000, "done"],
      ["reconnecting", 5000, "done"],
    ]);
  });

  it.each([
    ["preparing listed first", ["preparing", "started"]],
    ["started listed first", ["started", "preparing"]],
  ])("orders events that share a millisecond by when they happen (%s)", (_label, tied) => {
    const sameMs = tied.map((which) =>
      which === "started"
        ? event({ kind: "started", at: second(0) })
        : event({ kind: "stage_entered", stage: "preparing", at: second(0) }),
    );
    const events = [
      event({ kind: "completed", at: second(20) }),
      event({ kind: "stage_entered", stage: "saving", at: second(5) }),
      ...sameMs,
    ];
    const operation = only(groupLog(events, never));
    expect(operation.startedAt).toBe(second(0));
    expect(operation.steps.map((step) => [step.stage, step.durationMs])).toEqual([
      ["preparing", 5000],
      ["saving", 15000],
    ]);
  });

  it("keeps a running operation running only while the caller says so", () => {
    const events = [
      event({ kind: "stage_entered", stage: "preparing", at: second(5) }),
      event({ kind: "started", at: second(0) }),
    ];
    const running = only(groupLog(events, (id) => id === "op-1"));
    expect(running.status).toBe("running");
    expect(running.endedAt).toBeNull();
    expect(running.steps).toEqual([
      { stage: "preparing", startedAt: second(5), durationMs: null, state: "current" },
    ]);
  });

  it("shows an operation without an end event as ended when nothing is running it", () => {
    const events = [
      event({ kind: "stage_entered", stage: "saving", at: second(10) }),
      event({ kind: "stage_entered", stage: "preparing", at: second(5) }),
      event({ kind: "started", at: second(0) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.status).toBe("ended");
    expect(operation.endedAt).toBeNull();
    expect(operation.steps.map((step) => [step.stage, step.durationMs, step.state])).toEqual([
      ["preparing", 5000, "done"],
      ["saving", null, "pending"],
    ]);
  });

  it("never gives a negative duration for equal or reversed timestamps", () => {
    const events = [
      event({ kind: "completed", at: second(3) }),
      event({ kind: "stage_entered", stage: "saving", at: second(3) }),
      event({ kind: "stage_entered", stage: "preparing", at: second(3) }),
      event({ kind: "started", at: second(3) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.steps.map((step) => step.durationMs)).toEqual([0, 0]);

    const reversed = [
      event({ kind: "started", at: second(10) }),
      event({ kind: "stage_entered", stage: "preparing", at: second(8) }),
      event({ kind: "completed", at: second(2) }),
    ];
    const durations = only(groupLog(reversed, never)).steps.map((step) => step.durationMs);
    expect(durations.every((ms) => ms === null || ms >= 0)).toBe(true);
  });

  it("reports four steps for a recover", () => {
    const events = [
      event({ kind: "started", action: "recover", at: second(0) }),
      event({ kind: "completed", action: "recover", at: second(9) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.action).toBe("recover");
    expect(operation.totalSteps).toBe(4);
  });

  it("marks the failing step and carries the reason code", () => {
    const events = [
      event({ kind: "started", at: second(0) }),
      event({ kind: "stage_entered", stage: "preparing", at: second(1) }),
      event({ kind: "stage_entered", stage: "saving", at: second(4) }),
      event({ kind: "failed", stage: "saving", reason: "workspace_too_large", at: second(9) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.status).toBe("failed");
    expect(operation.failure).toEqual({ stage: "saving", reason: "workspace_too_large" });
    expect(operation.steps.map((step) => [step.stage, step.durationMs, step.state])).toEqual([
      ["preparing", 3000, "done"],
      ["saving", 5000, "failed"],
    ]);
  });

  it("shows a failed boot as one failure with no steps", () => {
    const events = [
      event({ kind: "started", action: "boot", at: second(0) }),
      event({ kind: "failed", action: "boot", reason: "host_firewall", at: second(2) }),
    ];
    const operation = only(groupLog(events, never));
    expect(operation.status).toBe("failed");
    expect(operation.totalSteps).toBe(1);
    expect(operation.steps).toEqual([]);
    expect(operation.failure).toEqual({ stage: null, reason: "host_firewall" });
  });

  it("lists stops as their own entries, newest first among operations", () => {
    const events = [
      event({
        kind: "stopped",
        operationId: "stop-1",
        action: null,
        reason: "host_restarted",
        at: second(50),
      }),
      event({ kind: "completed", operationId: "op-2", at: second(30) }),
      event({ kind: "started", operationId: "op-2", at: second(20) }),
      event({ kind: "completed", operationId: "op-1", at: second(10) }),
      event({ kind: "started", operationId: "op-1", at: second(0) }),
    ];
    const entries = groupLog(events, never);
    expect(entries.map((entry) => ("kind" in entry ? "stop" : entry.operationId))).toEqual([
      "stop",
      "op-2",
      "op-1",
    ]);
    expect(entries[0]).toEqual({
      kind: "stop",
      computerId: "computer-1",
      name: "Ada",
      mode: "dedicated",
      reason: "host_restarted",
      at: second(50),
    });
  });
});

describe("formatElapsed", () => {
  it("formats minutes and seconds, then hours", () => {
    expect(formatElapsed(28000)).toBe("0:28");
    expect(formatElapsed(65000)).toBe("1:05");
    expect(formatElapsed(3723000)).toBe("1:02:03");
  });

  it("shows 0:00 for negative or non-numeric input", () => {
    expect(formatElapsed(-5000)).toBe("0:00");
    expect(formatElapsed(Number.NaN)).toBe("0:00");
  });
});
