import type { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { replyUnderway, stepHeading, workOf } from "./work-steps";

describe("workOf", () => {
  it("gives each call with words of its own a line, and groups identical ones", () => {
    const work = workOf(
      [
        {
          kind: "steps",
          steps: [
            {
              label: "Shell",
              count: 3,
              callTimes: [
                { title: "Read the log", detail: "cat log" },
                { detail: "ls\npwd" },
                { detail: "ls\npwd" },
              ],
            },
            { label: "Web search", count: 2 },
          ],
        },
      ],
      true,
    );
    expect(work?.steps.map((step) => [stepHeading(step), step.count])).toEqual([
      ["Read the log", 1],
      ["ls", 2],
      ["Web search", 2],
    ]);
  });

  it("lists a call that still waits for the bot's sentence to end", () => {
    const work = workOf(
      [
        { kind: "steps", steps: [{ label: "Shell", count: 1, callTimes: [{ title: "Look" }] }] },
        {
          kind: "progress",
          text: "Let me check",
          pendingToolNames: ["shell"],
          pendingToolCalls: [{ title: "Read the log" }],
        },
      ],
      true,
    );
    expect(work?.steps.map(stepHeading)).toEqual(["Look", "Read the log"]);
    expect(work?.writing).toBeUndefined();
  });

  it("is nothing for a plain reply, or for thinking that is switched off", () => {
    const thinking: MessageBlock = { kind: "reasoning", reasoning: "Hm." };
    expect(workOf([{ kind: "text", text: "Hi" }], true)).toBeNull();
    expect(workOf([thinking], false)).toBeNull();
    expect(workOf([thinking], true)?.reasoning).toBe("Hm.");
  });
});

describe("replyUnderway", () => {
  const progress = (text: string, more = {}): MessageBlock[] => [
    { kind: "progress", text, ...more },
  ];
  it("tells the answer from a line written before the next step", () => {
    expect(replyUnderway(progress("Let me check the log."))).toBe(false);
    expect(replyUnderway(progress("First part.\n\nSecond part."))).toBe(true);
    expect(replyUnderway(progress("word ".repeat(60)))).toBe(true);
    expect(replyUnderway(progress("word ".repeat(60), { activity: true }))).toBe(false);
  });
});
