import {
  SandboxAllowanceUsedError,
  SandboxEgressNotEnforcedError,
  SandboxUnavailableError,
  SandboxUnresponsiveError,
  WorkspaceTooLargeError,
} from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { failureReason, recordComputerEvent } from "./computer-events.js";

describe("failureReason", () => {
  it("names each known failure", () => {
    expect(failureReason(new SandboxEgressNotEnforcedError())).toBe("host_firewall");
    expect(failureReason(new SandboxAllowanceUsedError())).toBe("allowance_used");
    expect(failureReason(new WorkspaceTooLargeError("bytes"))).toBe("workspace_too_large");
    expect(failureReason(new SandboxUnavailableError())).toBe("provider_unavailable");
    expect(failureReason(new SandboxUnresponsiveError("timed out"))).toBe("provider_unresponsive");
  });

  it("reports anything else as unknown without carrying its text", () => {
    expect(failureReason(new Error("secret https://internal.example"))).toBe("unknown");
    expect(failureReason("secret https://internal.example")).toBe("unknown");
  });
});

describe("recordComputerEvent", () => {
  const event = {
    computerId: "computer-1",
    spaceId: "space-1",
    operationId: "operation-1",
    kind: "started",
  } as const;

  it("skips an event it already has and stores no stage as an empty string", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    await recordComputerEvent({ computerEvent: { createMany } } as never, event);
    expect(createMany).toHaveBeenCalledWith({
      data: [{ ...event, stage: "" }],
      skipDuplicates: true,
    });
  });

  it("does not throw when the write fails", async () => {
    const createMany = vi.fn().mockRejectedValue(new Error("connection lost"));
    await expect(
      recordComputerEvent({ computerEvent: { createMany } } as never, {
        ...event,
        stage: "saving",
      }),
    ).resolves.toBeUndefined();
  });
});
