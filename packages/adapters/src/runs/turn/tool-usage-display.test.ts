import { expect, it } from "vitest";
import { displayToolCallArguments, toolUsageForReply } from "./tool-usage-display.js";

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
  );
  expect(history?.groups[0]?.[0]).toHaveLength(41);
  expect(history?.groups[0]?.[0]?.[40]).toEqual({ arguments: "call-40" });
  expect(
    toolUsageForReply([{ kind: "steps", steps: [{ label: "Other", count: 41 }] }], calls, captured),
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
