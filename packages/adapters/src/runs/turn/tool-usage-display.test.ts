import { expect, it } from "vitest";
import {
  displayToolCallArguments,
  keepDisplayToolResult,
  toolUsageForReply,
} from "./tool-usage-display.js";

it("aligns independent call details to their rows past the model's replay limit", () => {
  const calls = Array.from({ length: 41 }, (_, index) => ({
    label: "Shell",
    executionId: `call-${index}`,
  }));
  const captured = new Map(
    calls.map(({ executionId }) => [executionId, { arguments: executionId }]),
  );
  const history = toolUsageForReply(
    [{ kind: "steps", steps: [{ label: "Shell", count: 41 }] }],
    calls,
    captured,
    [],
  );
  expect(history?.groups[0]?.[0]).toHaveLength(41);
  expect(history?.groups[0]?.[0]?.[40]).toEqual({ arguments: "call-40" });
  expect(
    toolUsageForReply(
      [{ kind: "steps", steps: [{ label: "Other", count: 41 }] }],
      calls,
      captured,
      [],
    ),
  ).toBeUndefined();
});

it("never keeps secret-tool arguments and redacts values and credential-like keys", () => {
  const value = "sensitive-test-value";
  expect(displayToolCallArguments("request_secret", { command: value }, [value])).toBeUndefined();
  const captured = displayToolCallArguments(
    "shell",
    { command: `echo ${value}`, token: "credential-test-value" },
    [value],
  );
  expect(captured?.arguments).toContain("echo");
  expect(captured?.arguments).not.toContain(value);
  expect(captured?.arguments).not.toContain("credential-test-value");
});

it("redacts secrets learned after a display call was captured", () => {
  const secret = "a-secret-learned-later";
  const captured = new Map([
    ["call-1", { arguments: `command ${secret}`, result: `output ${secret}` }],
  ]);
  const history = toolUsageForReply(
    [{ kind: "steps", steps: [{ label: "Shell", count: 1 }] }],
    [{ label: "Shell", executionId: "call-1" }],
    captured,
    [secret],
  );
  const call = history?.groups[0]?.[0]?.[0];
  expect(call?.arguments).toContain("command");
  expect(call?.result).toContain("output");
  expect(JSON.stringify(call)).not.toContain(secret);
});

it.each([
  "HTTP/2 200\nSet-Cookie: fixture=value",
  '{"headers":{"cookie":["fixture=value"]}}',
  '[["Proxy-Authorization", "Basic fixture-value"]]',
  `${"x".repeat(5_000)}\nSet-Cookie: ${"y".repeat(5_000)}`,
])("withholds results containing credential headers before bounding display text", (text) => {
  const toolUsage = new Map([["call", { arguments: "{}" }]]);
  keepDisplayToolResult(
    { toolUsage },
    {
      name: "shell",
      executionId: "call",
      durationMs: 20,
      result: { content: [{ type: "text", text }] },
    },
    [],
  );
  expect(toolUsage.get("call")).toEqual({ arguments: "{}", outcome: "succeeded" });
});

it("withholds arguments containing cookie headers", () => {
  const captured = displayToolCallArguments(
    "shell",
    { command: "request -H 'Cookie: fixture=value'" },
    [],
  );
  expect(captured).toEqual({});
});

it("keeps ordinary results for inspection", () => {
  const toolUsage = new Map([["call", {}]]);
  keepDisplayToolResult(
    { toolUsage },
    {
      name: "shell",
      executionId: "call",
      durationMs: 20,
      result: { content: [{ type: "text", text: "done" }] },
    },
    [],
  );
  expect(toolUsage.get("call")).toEqual({ result: "done", outcome: "succeeded" });
});
