import type { AgentTool } from "@earendil-works/pi-agent-core";
import { describe, expect, it, vi } from "vitest";
import { buildTurnCheckpoint, serializeCapturedTurnCheckpoint } from "../pi-runtime-checkpoint.js";
import { HISTORY_ASSISTANT, NO_USAGE } from "../pi-runtime-history.js";
import {
  executePartialParallelBatch,
  PartialParallelToolBatchCoordinator,
  partitionToolBatch,
} from "./pi-tool-batch.js";

describe("partial-parallel tool batch execution", () => {
  const sequential = new Set(["remember", "browser_act", "schedule_create"]);

  it("partitions mixed batches into parallel-safe segments and ordered sequential calls", () => {
    const segments = partitionToolBatch(
      [
        { id: "1", name: "web_search", arguments: {} },
        { id: "2", name: "web_fetch", arguments: {} },
        { id: "3", name: "remember", arguments: {} },
        { id: "4", name: "read_file", arguments: {} },
        { id: "5", name: "list_files", arguments: {} },
      ],
      (name) => sequential.has(name),
    );
    expect(
      segments.map((s) => (s.mode === "parallel" ? s.calls.map((c) => c.id) : s.call.id)),
    ).toEqual([["1", "2"], "3", ["4", "5"]]);
  });

  it("runs parallel-safe calls concurrently while keeping sequential calls ordered", async () => {
    const active = new Set<string>();
    let maxParallel = 0;
    const order: string[] = [];

    const results = await executePartialParallelBatch(
      [
        { id: "p1", name: "web_search", arguments: {} },
        { id: "p2", name: "web_fetch", arguments: {} },
        { id: "s1", name: "remember", arguments: {} },
        { id: "p3", name: "read_file", arguments: {} },
      ],
      (name) => sequential.has(name),
      async (call) => {
        active.add(call.id);
        maxParallel = Math.max(maxParallel, active.size);
        order.push(`start:${call.id}`);
        await new Promise((resolve) => setTimeout(resolve, call.id === "p1" ? 20 : 5));
        order.push(`end:${call.id}`);
        active.delete(call.id);
        return call.id;
      },
    );

    expect(results).toEqual(["p1", "p2", "s1", "p3"]);
    expect(maxParallel).toBe(2);
    // Sequential call starts only after both earlier parallel calls finished.
    expect(order.indexOf("start:s1")).toBeGreaterThan(order.indexOf("end:p1"));
    expect(order.indexOf("start:s1")).toBeGreaterThan(order.indexOf("end:p2"));
    // Trailing call starts only after sequential call finished.
    expect(order.indexOf("start:p3")).toBeGreaterThan(order.indexOf("end:s1"));
  });

  it("excludes message_user from parallel batch segments", () => {
    const segments = partitionToolBatch(
      [
        { id: "1", name: "web_search", arguments: {} },
        { id: "2", name: "message_user", arguments: { text: "first" } },
        { id: "3", name: "message_user", arguments: { text: "second" } },
        { id: "4", name: "web_fetch", arguments: {} },
      ],
      (name) => sequential.has(name),
    );
    expect(
      segments.map((s) => (s.mode === "parallel" ? s.calls.map((c) => c.id) : s.call.id)),
    ).toEqual([["1"], "2", "3", ["4"]]);
  });

  it("passes signal through runOrAwait, catches prepareArguments/validation errors, and records finished siblings", async () => {
    const coordinator = new PartialParallelToolBatchCoordinator();
    const seenSignals = new Map<string, AbortSignal | undefined>();
    const makeResult = (text: string) => ({
      content: [{ type: "text" as const, text }],
      details: { ok: true },
    });
    const execSearch = vi.fn(async (id: string, _params: unknown, signal?: AbortSignal) => {
      seenSignals.set(id, signal);
      return makeResult(`search:${id}`);
    });
    const execFetch = vi.fn(async (id: string, _params: unknown, signal?: AbortSignal) => {
      seenSignals.set(id, signal);
      return makeResult(`fetch:${id}`);
    });
    coordinator.registerTool("web_search", execSearch);
    coordinator.registerTool("web_fetch", execFetch);

    const tools: AgentTool[] = [
      {
        name: "web_search",
        label: "web_search",
        description: "search",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
        } as never,
        prepareArguments: (raw: unknown) => {
          const obj = raw as { query?: string; boom?: boolean };
          if (obj.boom) throw new Error("bad prepare");
          return obj;
        },
        execute: vi.fn(),
      },
      {
        name: "web_fetch",
        label: "web_fetch",
        description: "fetch",
        parameters: {
          type: "object",
          properties: { url: { type: "string" } },
          required: ["url"],
        } as never,
        execute: vi.fn(),
      },
      {
        name: "remember",
        label: "remember",
        description: "remember",
        executionMode: "sequential",
        parameters: { type: "object", properties: {} } as never,
        execute: vi.fn(),
      },
    ];

    // prepareArguments throwing or schema failing must not throw from prepareBatch.
    expect(() =>
      coordinator.prepareBatch(
        [
          { id: "c1", name: "web_search", arguments: { query: "a" } },
          { id: "c_bad_prepare", name: "web_search", arguments: { boom: true } },
          { id: "c_bad_schema", name: "web_fetch", arguments: {} },
          { id: "c2", name: "web_fetch", arguments: { url: "https://example.test" } },
          { id: "s1", name: "remember", arguments: {} },
        ],
        tools,
      ),
    ).not.toThrow();

    expect(coordinator.hasParallelSegmentFor("c1")).toBe(true);
    expect(coordinator.hasParallelSegmentFor("c2")).toBe(true);
    expect(coordinator.hasParallelSegmentFor("c_bad_prepare")).toBe(false);
    expect(coordinator.hasParallelSegmentFor("c_bad_schema")).toBe(false);

    const controller = new AbortController();
    const res1 = await coordinator.runOrAwait("c1", { query: "a" }, controller.signal, execSearch);
    expect(res1.content[0]).toEqual({ type: "text", text: "search:c1" });
    await coordinator.settlePending();
    expect(seenSignals.get("c1")).toBe(controller.signal);
    expect(seenSignals.get("c2")).toBe(controller.signal);
    expect(coordinator.hasExecutedParallelBatch()).toBe(true);
    expect(coordinator.finishedCalls.has("c2")).toBe(true);

    const model = { provider: "test", id: "test" };
    const checkpoint = buildTurnCheckpoint({
      stateMessages: [
        {
          ...HISTORY_ASSISTANT,
          role: "assistant",
          usage: structuredClone(NO_USAGE),
          stopReason: "toolUse",
          timestamp: 1,
          content: [
            { type: "toolCall", id: "c1", name: "web_search", arguments: { query: "a" } },
            {
              type: "toolCall",
              id: "c2",
              name: "web_fetch",
              arguments: { url: "https://example.test" },
            },
            { type: "toolCall", id: "s1", name: "remember", arguments: {} },
          ],
        },
      ],
      restoringCalls: false,
      tools,
      pendingToolCallId: "c1",
      toolCallCount: 1,
      mainModelConfig: model,
      provider: model.provider,
      modelId: model.id,
      systemPrompt: "",
      representedHistoryIds: new Set(),
    });
    expect(checkpoint.executionMode).toBe("sequential");
    const serialized = JSON.parse(
      serializeCapturedTurnCheckpoint(checkpoint, coordinator.finishedCalls, true),
    ) as { messages: Array<{ role: string; toolCallId?: string }> };
    expect(serialized.messages.some((m) => m.role === "toolResult" && m.toolCallId === "c2")).toBe(
      true,
    );
  });
});
