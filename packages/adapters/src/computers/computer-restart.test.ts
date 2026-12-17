import type {
  AdapterContext,
  ComputerRef,
  NotificationProvider,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import { SandboxUnavailableError } from "@rakazo/adapter-kit";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyRunComputer } from "../runs/assembly/run-computer.js";
import { probeBackgroundWork } from "./computer-idle.js";
import {
  describeComputerRestartReason,
  handleUnexpectedComputerRestart,
  reconcileRunningComputers,
} from "./computer-restart.js";
import { sandboxNotFoundError } from "./sandbox/sandbox-errors.js";

function fakeDeps(
  options: {
    workItems?: Array<{
      id: string;
      botId: string;
      threadId: string;
      userId: string;
      runId: string;
      summary: string | null;
    }>;
    runningComputers?: Array<Record<string, unknown>>;
    sandbox?: Partial<SandboxProvider>;
    activeRun?: { id: string; trigger: string; createdAt: Date } | null;
  } = {},
) {
  const workItems = [...(options.workItems ?? [])];
  const createdTasks: Array<Record<string, unknown>> = [];
  const createdRuns: Array<Record<string, unknown>> = [];
  const computerUpdates: Array<{ where: unknown; data: unknown }> = [];
  const alerts: Array<{ userId: string; alert: Record<string, unknown> }> = [];
  const pushNotices: Array<Record<string, unknown>> = [];
  const notified: Array<{ threadId: string; seq: number }> = [];
  const appendedEvents: Array<Record<string, unknown>> = [];
  const enqueuedJobs: Array<{ name: string; [key: string]: unknown }> = [];
  const jobs = {
    enqueue: vi.fn(async (job: { name: string; [key: string]: unknown }) => {
      enqueuedJobs.push(job);
    }),
  };
  let runSeq = 0;
  const logged: Array<Record<string, unknown>> = [];

  const prisma = {
    computerEvent: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        logged.push(...data);
        return { count: data.length };
      }),
    },
    computer: {
      findMany: vi.fn(async () => options.runningComputers ?? []),
      updateMany: vi.fn(async ({ where, data }: { where: unknown; data: unknown }) => {
        computerUpdates.push({ where, data });
        return { count: 1 };
      }),
    },
    computerBackgroundWork: {
      findMany: vi.fn(async () => [...workItems]),
      deleteMany: vi.fn(async ({ where }: { where: { id?: string | { in: string[] } } }) => {
        if (typeof where.id === "string") {
          const idx = workItems.findIndex((item) => item.id === where.id);
          if (idx === -1) return { count: 0 };
          workItems.splice(idx, 1);
          return { count: 1 };
        }
        if (where.id && "in" in where.id) {
          const ids = new Set(where.id.in);
          const before = workItems.length;
          for (let i = workItems.length - 1; i >= 0; i -= 1) {
            if (ids.has(workItems[i]!.id)) workItems.splice(i, 1);
          }
          return { count: before - workItems.length };
        }
        const count = workItems.length;
        workItems.length = 0;
        return { count };
      }),
    },
    bot: {
      findMany: vi.fn(async () => [
        {
          id: "bot-1",
          name: "Coder",
          color: "blue",
          avatarSet: "set-1",
          thread: { id: "thread-1", groupId: null, externalConversationId: null },
        },
      ]),
    },
    spaceMember: {
      findMany: vi.fn(async () => [{ userId: "user-1" }]),
    },
    space: {
      findUnique: vi.fn(async () => ({ deletingAt: null, pausedAt: null })),
    },
    run: {
      findFirst: vi.fn(async () => options.activeRun ?? null),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        runSeq += 1;
        const row = { id: `run-${runSeq}`, ...data };
        createdRuns.push(row);
        return row;
      }),
    },
    task: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `task-${createdTasks.length + 1}`, ...data };
        createdTasks.push(row);
        return row;
      }),
    },
    message: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "msg-1",
        seq: 1,
        ...data,
      })),
    },
    thread: {
      findUnique: vi.fn(async () => ({ lastSeq: 0 })),
      update: vi.fn(async () => ({ lastSeq: 1 })),
    },
    event: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "evt-1",
        seq: 1,
        ...data,
      })),
    },
    computerRun: {
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    computerExecutionLease: {
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    $queryRaw: vi.fn(async () => [{ lock: "1" }]),
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  } as unknown as PrismaClient;

  const events = {
    append: vi.fn(async (input: Record<string, unknown>) => {
      appendedEvents.push(input);
      return { id: "evt-status", seq: 2, ...input };
    }),
    notify: vi.fn(async (threadId: string, seq: number) => {
      notified.push({ threadId, seq });
    }),
    publishSpaceChange: vi.fn(async () => undefined),
    publishChatAlert: vi.fn((userId: string, alert: Record<string, unknown>) => {
      alerts.push({ userId, alert });
    }),
  } as unknown as ThreadEvents;

  const notifications = {
    send: vi.fn(async (msg: Record<string, unknown>) => {
      pushNotices.push(msg);
    }),
  } as unknown as NotificationProvider;

  const sandbox = options.sandbox
    ? ({
        describe: () => ({ id: "docker", capabilities: { persistentHome: true } }),
        isRunning: vi.fn(async () => true),
        execute: vi.fn(async function* () {
          yield { type: "stdout" as const, data: "" };
          yield { type: "exit" as const, code: 1 };
        }),
        ...options.sandbox,
      } as unknown as SandboxProvider)
    : undefined;

  return {
    deps: { prisma, events, jobs, notifications, sandbox, probeBackgroundWork },
    createdTasks,
    createdRuns,
    computerUpdates,
    alerts,
    pushNotices,
    notified,
    appendedEvents,
    enqueuedJobs,
    jobs,
    logged,
    events,
  };
}

describe("computer restart detection and recovery", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("formats clear human-readable restart reasons without em dashes", () => {
    expect(describeComputerRestartReason({ oomKilled: true, exitCode: 137 })).toContain(
      "out of memory",
    );
    expect(describeComputerRestartReason({ error: "container_not_found" })).toContain("missing");
    expect(describeComputerRestartReason({ error: "active_limit" })).toContain("runtime limit");
    expect(describeComputerRestartReason({ error: "restarted_in_place", exitCode: 143 })).toContain(
      "restarted unexpectedly",
    );
    expect(describeComputerRestartReason({ exitCode: 137 })).toContain("SIGKILL");
    expect(describeComputerRestartReason(null)).not.toContain("—");
  });

  it("alerts the user, posts a thread note, and wakes bots with interrupted background work", async () => {
    const occurredAt = new Date("2026-12-13T16:20:00.000Z");
    const harness = fakeDeps({
      workItems: [
        {
          id: "work-1",
          botId: "bot-1",
          threadId: "thread-1",
          userId: "user-1",
          runId: "run-0",
          summary: "npm run train",
        },
      ],
    });

    const outcome = await handleUnexpectedComputerRestart(
      harness.deps,
      {
        id: "comp-1",
        spaceId: "space-1",
        scope: "team",
        userId: "user-1",
        memberBotId: null,
      },
      {
        occurredAt,
        stopDetail: { oomKilled: true, exitCode: 137 },
        status: "stopped",
      },
    );

    expect(outcome).toEqual({ notified: true, wokenBotIds: ["bot-1"] });
    expect(harness.computerUpdates[0]?.data).toMatchObject({
      lastRestartAt: occurredAt,
      restartDismissedAt: null,
    });
    expect(harness.createdRuns).toHaveLength(1);
    expect(harness.createdRuns[0]).toMatchObject({
      botId: "bot-1",
      threadId: "thread-1",
      trigger: "resume",
      status: "queued",
    });
    expect(harness.createdTasks[0]?.prompt).toContain("npm run train");
    expect(harness.enqueuedJobs.some((job) => job.name === "run.continue")).toBe(true);
    expect(harness.alerts).toHaveLength(1);
    expect(harness.alerts[0]?.alert).toMatchObject({
      kind: "failure",
      title: "Coder's computer restarted",
      botId: "bot-1",
    });
    expect(harness.pushNotices).toHaveLength(1);
    expect(harness.appendedEvents.some((evt) => evt.type === "computer.status")).toBe(true);
    expect(harness.notified).toHaveLength(1);
  });

  it.each([
    [{ error: "container_not_found" }, "container_missing"],
    [{ error: "auto_recovery" }, "unresponsive"],
    [{ error: "restarted_in_place", exitCode: 143 }, "restarted"],
    [{ error: "provider_stopped", exitCode: 1 }, "unknown"],
    [{ oomKilled: true, exitCode: 137 }, "unknown"],
  ])("logs one unplanned stop with a fixed reason (%o)", async (stopDetail, reason) => {
    const occurredAt = new Date("2026-12-13T16:20:00.000Z");
    const harness = fakeDeps();
    const computer = {
      id: "comp-1",
      spaceId: "space-1",
      scope: "team",
      userId: "user-1",
      memberBotId: null,
    };

    await handleUnexpectedComputerRestart(harness.deps, computer, { occurredAt, stopDetail });

    expect(harness.logged).toEqual([
      {
        computerId: "comp-1",
        spaceId: "space-1",
        botId: null,
        operationId: `stop:comp-1:${occurredAt.getTime()}`,
        kind: "stopped",
        stage: "",
        reason,
      },
    ]);
    expect(harness.events.publishSpaceChange).toHaveBeenCalledWith("space-1", "computerUpdates");
  });

  it("leaves a computer stopped at its active limit to the stop that logs it", async () => {
    const harness = fakeDeps({
      workItems: [
        {
          id: "work-1",
          botId: "bot-1",
          threadId: "thread-1",
          userId: "user-1",
          runId: "run-0",
          summary: null,
        },
      ],
    });

    await handleUnexpectedComputerRestart(
      harness.deps,
      { id: "comp-1", spaceId: "space-1", scope: "team", userId: "user-1", memberBotId: null },
      { stopDetail: { error: "active_limit" }, status: "suspended", onlyIfHadWork: true },
    );

    expect(harness.logged).toEqual([]);
  });

  it("does not queue a duplicate wake for bots already recovering in-turn via suppressWakeBotIds", async () => {
    const harness = fakeDeps({
      workItems: [
        {
          id: "work-1",
          botId: "bot-1",
          threadId: "thread-1",
          userId: "user-1",
          runId: "run-0",
          summary: "sleep 100",
        },
      ],
    });

    const outcome = await handleUnexpectedComputerRestart(
      harness.deps,
      {
        id: "comp-1",
        spaceId: "space-1",
        scope: "team",
        userId: "user-1",
        memberBotId: null,
      },
      {
        stopDetail: { error: "provider_stopped" },
        status: "running",
        suppressWakeBotIds: ["bot-1"],
      },
    );

    expect(outcome).toEqual({ notified: true, wokenBotIds: [] });
    expect(harness.createdRuns).toHaveLength(0);
    expect(harness.alerts).toHaveLength(1);
  });

  it("reconciles stopped containers and in-place StartedAt restarts on running computers", async () => {
    const t0 = new Date("2026-12-13T16:00:00.000Z");
    const tRestart = new Date("2026-12-13T16:20:00.000Z");
    const harness = fakeDeps({
      runningComputers: [
        {
          id: "comp-stopped",
          spaceId: "space-1",
          homeKey: "bot-1",
          kind: "docker",
          scope: "team",
          userId: "user-1",
          memberBotId: null,
          providerRef: "box-stopped",
          runningSince: t0,
          providerStartedAt: t0,
          lastRestartAt: null,
          lastRestartReason: null,
          controlLeaseId: null,
        },
        {
          id: "comp-restarted",
          spaceId: "space-1",
          homeKey: "bot-2",
          kind: "docker",
          scope: "team",
          userId: "user-1",
          memberBotId: null,
          providerRef: "box-restarted",
          runningSince: t0,
          providerStartedAt: t0,
          lastRestartAt: null,
          lastRestartReason: null,
          controlLeaseId: null,
        },
      ],
      sandbox: {
        inspectRuntime: vi.fn(async (ref: ComputerRef) => {
          if (ref.providerRef === "box-stopped") {
            return {
              running: false,
              finishedAt: tRestart.toISOString(),
              exitCode: 137,
              oomKilled: true,
            };
          }
          return {
            running: true,
            startedAt: tRestart.toISOString(),
            finishedAt: tRestart.toISOString(),
            exitCode: 143,
            oomKilled: false,
          };
        }),
      },
    });

    const acted = await reconcileRunningComputers(harness.deps);
    expect(acted).toBe(2);
    expect(harness.alerts).toHaveLength(2);
    expect(harness.deps.prisma.computer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ state: "running", maintenanceId: null }),
      }),
    );
    expect(harness.computerUpdates[0]?.where).toMatchObject({
      id: "comp-stopped",
      state: "running",
      maintenanceId: null,
    });
    expect(harness.computerUpdates[2]?.where).toMatchObject({
      id: "comp-restarted",
      state: "running",
      maintenanceId: null,
    });
  });

  it("treats sandbox unavailability outages during reconcile as transient without stopping computers", async () => {
    const harness = fakeDeps({
      runningComputers: [
        {
          id: "comp-1",
          spaceId: "space-1",
          homeKey: "bot-1",
          kind: "docker",
          scope: "team",
          userId: "user-1",
          memberBotId: null,
          providerRef: "box-1",
          runningSince: new Date(),
          providerStartedAt: new Date(),
          lastRestartAt: null,
          lastRestartReason: null,
          controlLeaseId: null,
        },
      ],
      sandbox: {
        inspectRuntime: vi.fn(async () => {
          throw new SandboxUnavailableError({ cause: "supervisor down" });
        }),
      },
    });

    const acted = await reconcileRunningComputers(harness.deps);
    expect(acted).toBe(0);
    expect(harness.computerUpdates).toHaveLength(0);
    expect(harness.alerts).toHaveLength(0);
  });

  it("detects gone containers reported via SandboxNotFoundError during reconcile", async () => {
    const harness = fakeDeps({
      runningComputers: [
        {
          id: "comp-1",
          spaceId: "space-1",
          homeKey: "bot-1",
          kind: "docker",
          scope: "team",
          userId: "user-1",
          memberBotId: null,
          providerRef: "box-gone",
          runningSince: new Date(),
          providerStartedAt: new Date(),
          lastRestartAt: null,
          lastRestartReason: null,
          controlLeaseId: null,
        },
      ],
      sandbox: {
        isRunning: vi.fn(async () => {
          throw sandboxNotFoundError("gone");
        }),
      },
    });

    const acted = await reconcileRunningComputers(harness.deps);
    expect(acted).toBe(1);
    expect(harness.computerUpdates[0]?.data).toMatchObject({ state: "stopped", providerRef: null });
  });

  it("re-provisions after lazyRunComputer.invalidate() clears the cached dead handle", async () => {
    let calls = 0;
    const lazy = lazyRunComputer(async (): Promise<ComputerRef> => {
      calls += 1;
      return { id: `ref-${calls}`, botId: "bot-1", kind: "docker", providerRef: `ref-${calls}` };
    });

    const first = await lazy.get();
    expect(first.providerRef).toBe("ref-1");
    expect(lazy.ready?.providerRef).toBe("ref-1");

    lazy.invalidate();
    expect(lazy.ready).toBeUndefined();

    const second = await lazy.get();
    expect(second.providerRef).toBe("ref-2");
    expect(calls).toBe(2);
  });
});

// Keep AdapterContext reference type-checked cleanly in tests
const _unusedContextType: AdapterContext | undefined = undefined;
void _unusedContextType;
