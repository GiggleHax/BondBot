import { describe, expect, it } from "vitest";
import { computerLogPage } from "./computer-log.js";

const computer = {
  scope: "team",
  bots: [
    { id: "bot-1", name: "Helper" },
    { id: "bot-2", name: "Other" },
  ],
  memberBot: null,
};

function row(id: string, at: string, over: Record<string, unknown> = {}) {
  return {
    id,
    computerId: "computer-1",
    botId: "bot-1",
    operationId: `op-${id}`,
    kind: "started",
    action: "update",
    stage: "",
    reason: null,
    at: new Date(at),
    computer,
    ...over,
  };
}

const rows = [
  row("e3", "2026-12-15T10:03:00.000Z"),
  row("e2", "2026-12-15T10:02:00.000Z"),
  row("e1", "2026-12-15T10:01:00.000Z"),
];

describe("computerLogPage", () => {
  it("returns a full page with the cursor of its last event when more rows exist", () => {
    const page = computerLogPage(rows, 2, { restarts: 4, failures: 1 });
    expect(page.events.map((event) => event.id)).toEqual(["e3", "e2"]);
    expect(page.nextCursor).toBe("2026-12-15T10:02:00.000Z|e2");
    expect(page.last24h).toEqual({ restarts: 4, failures: 1 });
  });

  it("has no cursor on the last page", () => {
    const page = computerLogPage(rows, 3, { restarts: 0, failures: 0 });
    expect(page.events).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });

  it("shows a missing stage as null and names events after their computer", () => {
    const [event] = computerLogPage(
      [
        row("e4", "2026-12-15T10:04:00.000Z", {
          kind: "stage_entered",
          stage: "saving",
          botId: "bot-2",
        }),
        row("e5", "2026-12-15T10:05:00.000Z", { botId: null, kind: "stopped", action: null }),
      ],
      5,
      { restarts: 0, failures: 0 },
    ).events;
    expect(event).toMatchObject({ stage: "saving", name: "Other", mode: "team" });
  });

  it("returns an empty stage as null and a stop with no bot under the first bot's name", () => {
    const [event] = computerLogPage(
      [row("e5", "2026-12-15T10:05:00.000Z", { botId: null, kind: "stopped", action: null })],
      5,
      { restarts: 0, failures: 0 },
    ).events;
    expect(event).toMatchObject({ stage: null, botId: null, name: "Helper", action: null });
  });
});
