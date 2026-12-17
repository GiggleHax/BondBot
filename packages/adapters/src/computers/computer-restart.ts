import type {
  AdapterContext,
  ComputerRef,
  JobPublisher,
  NotificationMessage,
  NotificationProvider,
  SandboxProvider,
  SandboxStopDetail,
} from "@rakazo/adapter-kit";
import { isSandboxProviderOutage } from "@rakazo/adapter-kit";
import type { COMPUTER_STOP_REASONS } from "@rakazo/contracts";
import { ACTIVE_RUN_STATUSES, stoppedComputer, truncatePlainText } from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  recordComputerRunEnd,
  spaceTakesWork,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withTransactionRetry,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import { activeCodingAgent } from "../cloud-agents/coding-agent-activity.js";
import { automated } from "../messaging/automated-messages.prompt.js";
import { notificationIdentity } from "../notifications/notification-identity.js";
import { publishChatAlert } from "../runs/lifecycle/run-notifications.js";
import { wakeRun } from "../runs/wakeups/wake-run.js";
import { recordComputerEvent } from "./computer-events.js";
import type { probeBackgroundWork } from "./computer-idle.js";
import { postComputerNote } from "./computer-notes.js";
import { announceComputerStatus } from "./computer-status-events.js";
import { isSandboxGoneError } from "./sandbox/sandbox-errors.js";
import { sandboxKindCapabilities, sandboxKindsWhere } from "./sandbox/sandbox-kind-capabilities.js";
import { endTeachingWithLease } from "./screens/computer-control.js";
import { toComputerRef } from "./screens/computer-support.js";

const RECONCILE_BATCH_SIZE = 50;
const RECONCILE_IDLE_PROBE_WINDOW_MS = 10 * 60_000;
const NOTIFICATION_BODY_MAX_CHARS = 180;
const RESUME_QUEUED_DELAY_WHEN_BUSY_MS = 5_000;

type ComputerStopReason = (typeof COMPUTER_STOP_REASONS)[number];

const REMOTE_SANDBOX_KINDS = sandboxKindsWhere((capabilities) => !capabilities.runsOnUserMachine);

const DETACHED_RUN_PROBE = [
  "for pid_dir in /proc/[0-9]*; do",
  '  [ -r "$pid_dir/environ" ] || continue',
  '  tr "\\0" "\\n" < "$pid_dir/environ" 2>/dev/null | grep -E "^RAKAZO_JOB_RUN=" || true',
  "done",
].join("\n");

interface RestartComputerRecord {
  id: string;
  spaceId: string;
  homeKey: string;
  kind: string;
  scope: string;
  userId: string;
  memberBotId: string | null;
  providerRef: string | null;
  runningSince: Date | null;
  providerStartedAt?: Date | null;
  lastRestartAt?: Date | null;
  lastRestartReason?: string | null;
  controlLeaseId?: string | null;
}

interface ComputerRestartDeps {
  prisma: PrismaClient;
  events: ThreadEvents;
  jobs: Pick<JobPublisher, "enqueue">;
  notifications?: NotificationProvider;
  now?: () => Date;
}

/** The probe comes from the caller: the module that owns it imports this one. */
type ComputerReconcileDeps = ComputerRestartDeps & {
  probeBackgroundWork: typeof probeBackgroundWork;
};

export function describeComputerRestartReason(detail?: SandboxStopDetail | null): string {
  if (detail?.oomKilled) {
    return "The computer ran out of memory (OOM killed) and stopped.";
  }
  if (detail?.error === "container_not_found") {
    return "The computer container was missing or removed externally.";
  }
  if (detail?.error === "active_limit") {
    return "The computer reached its active runtime limit and stopped.";
  }
  if (detail?.error === "auto_recovery") {
    return "The computer became unresponsive and was automatically restarted.";
  }
  if (detail?.error === "restarted_in_place") {
    if (detail.exitCode !== undefined && detail.exitCode !== 0) {
      return `The computer restarted unexpectedly (previous exit code ${detail.exitCode}).`;
    }
    return "The computer restarted unexpectedly.";
  }
  if (detail?.error === "provider_stopped") {
    if (detail.exitCode !== undefined && detail.exitCode !== 0) {
      return `The computer stopped unexpectedly (exit code ${detail.exitCode}).`;
    }
    return "The computer stopped unexpectedly on its own.";
  }
  if (detail?.error) {
    const clean = truncatePlainText(detail.error, 140);
    if (detail.exitCode !== undefined && detail.exitCode !== 0) {
      return `The computer stopped unexpectedly (${clean}, exit code ${detail.exitCode}).`;
    }
    return `The computer stopped unexpectedly (${clean}).`;
  }
  if (detail?.exitCode !== undefined) {
    if (detail.exitCode === 137) {
      return "The computer was killed by SIGKILL (exit code 137, often memory pressure or host shutdown).";
    }
    if (detail.exitCode === 143) {
      return "The computer was terminated (exit code 143, host shutdown or container restart).";
    }
    if (detail.exitCode === 0) {
      return "The computer exited outside normal sleep and stopped.";
    }
    return `The computer exited unexpectedly with exit code ${detail.exitCode}.`;
  }
  return "The computer restarted or stopped unexpectedly.";
}

function formatRestartNote(occurredAt: Date, reason: string): string {
  const timeText = `${occurredAt.toISOString().replace("T", " ").slice(0, 19)} UTC`;
  return `Computer restarted at ${timeText}. ${reason}`;
}

function buildRestartResumePrompt(
  occurredAt: Date,
  reason: string,
  commandSummary?: string | null,
): string {
  const detail = commandSummary ? ` Previous tracked command: ${commandSummary}.` : "";
  return automated(
    `The computer restarted or stopped unexpectedly at ${occurredAt.toISOString()} (${reason}).${detail} ` +
      "Inspect your workspace and any files or job state that were in progress, report clearly what stopped, and continue or restart any interrupted work cleanly.",
  );
}

export async function recordComputerBackgroundWork(
  prisma: Pick<PrismaClient, "computerBackgroundWork">,
  input: {
    computerId: string;
    spaceId: string;
    botId: string;
    threadId: string;
    userId: string;
    runId: string;
    summary?: string | null;
  },
): Promise<void> {
  const now = new Date();
  await prisma.computerBackgroundWork.upsert({
    where: {
      computerId_botId_threadId: {
        computerId: input.computerId,
        botId: input.botId,
        threadId: input.threadId,
      },
    },
    create: {
      computerId: input.computerId,
      spaceId: input.spaceId,
      botId: input.botId,
      threadId: input.threadId,
      userId: input.userId,
      runId: input.runId,
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      updatedAt: now,
    },
    update: {
      userId: input.userId,
      runId: input.runId,
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      updatedAt: now,
    },
  });
}

export async function clearComputerBackgroundWorkForThread(
  prisma: Pick<PrismaClient, "computerBackgroundWork">,
  input: { botId: string; threadId: string; computerId?: string },
): Promise<void> {
  await prisma.computerBackgroundWork.deleteMany({
    where: {
      botId: input.botId,
      threadId: input.threadId,
      ...(input.computerId ? { computerId: input.computerId } : {}),
    },
  });
}

/**
 * Checks `/proc/[0-9]+/environ` for detached processes still carrying `RAKAZO_JOB_RUN=<runId>`,
 * catching setsid/nohup children whose file descriptors were closed. Returns null if probing failed.
 */
export async function probeDetachedRunWork(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
  runIds: readonly string[],
): Promise<Set<string> | null> {
  if (runIds.length === 0) return new Set();
  const wanted = new Set(runIds);
  let stdout = "";
  let exitCode: number | undefined;
  try {
    for await (const event of sandbox.execute(
      computer,
      {
        argv: ["bash", "-c", DETACHED_RUN_PROBE, "rakazo-detached-run-probe"],
        timeoutMs: 10_000,
      },
      context,
    )) {
      if (event.type === "stdout") stdout += event.data;
      else if (event.type === "exit") exitCode = event.code;
    }
  } catch {
    return null;
  }
  if (exitCode !== 0) return null;
  const active = new Set<string>();
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("RAKAZO_JOB_RUN=")) continue;
    const runId = line.slice("RAKAZO_JOB_RUN=".length).trim();
    if (wanted.has(runId)) active.add(runId);
  }
  return active;
}

interface InterruptedTarget {
  id: string;
  botId: string;
  threadId: string;
  userId: string;
  summary: string | null;
}

async function resolveComputerAlertTargets(
  prisma: PrismaClient,
  computer: Pick<RestartComputerRecord, "id" | "spaceId" | "scope" | "userId" | "memberBotId">,
): Promise<
  Array<{
    bot: { id: string; name: string; color: string; avatarSet: string };
    thread: { id: string; groupId: string | null; externalConversationId: string | null };
    recipients: string[];
  }>
> {
  if (computer.scope === "member" && computer.memberBotId && computer.userId) {
    const bot = await prisma.bot.findUnique({
      where: { id: computer.memberBotId },
      select: { id: true, name: true, color: true, avatarSet: true },
    });
    const thread = await prisma.thread.findUnique({
      where: {
        memberBotId_memberUserId: {
          memberBotId: computer.memberBotId,
          memberUserId: computer.userId,
        },
      },
      select: { id: true, groupId: true, externalConversationId: true },
    });
    if (!bot || !thread) return [];
    return [{ bot, thread, recipients: [computer.userId] }];
  }
  const [bots, members] = await Promise.all([
    prisma.bot.findMany({
      where: { computerId: computer.id },
      select: {
        id: true,
        name: true,
        color: true,
        avatarSet: true,
        thread: { select: { id: true, groupId: true, externalConversationId: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.spaceMember.findMany({
      where: { spaceId: computer.spaceId },
      select: { userId: true },
    }),
  ]);
  const recipients = members.map((member) => member.userId);
  const results: Array<{
    bot: { id: string; name: string; color: string; avatarSet: string };
    thread: { id: string; groupId: string | null; externalConversationId: string | null };
    recipients: string[];
  }> = [];
  for (const bot of bots) {
    if (!bot.thread) continue;
    results.push({
      bot: { id: bot.id, name: bot.name, color: bot.color, avatarSet: bot.avatarSet },
      thread: bot.thread,
      recipients,
    });
  }
  return results;
}

async function sendRestartUserAlert(
  deps: ComputerRestartDeps,
  computer: Pick<RestartComputerRecord, "id" | "spaceId" | "scope" | "userId" | "memberBotId">,
  reason: string,
  wokenBotIds: ReadonlySet<string>,
): Promise<void> {
  const targets = await resolveComputerAlertTargets(deps.prisma, computer);
  if (targets.length === 0) return;
  const preferred = targets.find((target) => wokenBotIds.has(target.bot.id)) ?? targets[0]!;
  if (preferred.recipients.length === 0) return;

  const botName = preferred.bot.name.trim() || "Bot";
  const wokenNames = targets
    .filter((target) => wokenBotIds.has(target.bot.id))
    .map((target) => target.bot.name.trim() || "Bot");
  const title = `${botName}'s computer restarted`;
  const wakeNote =
    wokenNames.length > 0 ? ` Waking ${wokenNames.join(", ")} to check and continue.` : "";
  const body = truncatePlainText(`${reason}${wakeNote}`, NOTIFICATION_BODY_MAX_CHARS);
  const message: NotificationMessage = {
    kind: "failure",
    title,
    body,
    botId: preferred.bot.id,
    threadId: preferred.thread.id,
  };

  for (const userId of preferred.recipients) {
    publishChatAlert(
      deps.events,
      { spaceId: computer.spaceId, userId },
      message,
      preferred.thread.groupId,
      preferred.thread.externalConversationId,
    );
  }

  if (!deps.notifications) return;
  const sender = await notificationIdentity(preferred.bot);
  await Promise.all(
    preferred.recipients.map((userId) =>
      deps
        .notifications!.send(
          {
            ...message,
            sender,
            ...(preferred.thread.groupId ? { groupId: preferred.thread.groupId } : {}),
          },
          {
            operationId: "computer-restart",
            traceId: computer.id,
            spaceId: computer.spaceId,
            userId,
            botId: preferred.bot.id,
            signal: new AbortController().signal,
          },
        )
        .catch((error: unknown) => {
          getLogger().error("computer restart notification failed", error, {
            "computer.id": computer.id,
          });
        }),
    ),
  );
}

async function claimAndWakeWorkItem(
  deps: ComputerRestartDeps,
  computer: Pick<RestartComputerRecord, "id" | "spaceId">,
  work: InterruptedTarget,
  occurredAt: Date,
  reason: string,
  suppressWake: boolean,
): Promise<{ woken: boolean }> {
  const result = await withTransactionRetry(() =>
    deps.prisma.$transaction(async (tx) => {
      const deleted = await tx.computerBackgroundWork.deleteMany({
        where: { id: work.id },
      });
      if (deleted.count !== 1) return null;
      if (suppressWake) return { runId: null as string | null, delayed: false };
      if (!(await spaceTakesWork(tx, computer.spaceId))) {
        return { runId: null as string | null, delayed: false };
      }

      const activeRun = await tx.run.findFirst({
        where: {
          botId: work.botId,
          threadId: work.threadId,
          status: { in: [...ACTIVE_RUN_STATUSES] },
        },
        select: { id: true, trigger: true, createdAt: true },
      });
      // Avoid piling up duplicate resume wakes if one was already queued for this incident.
      if (
        activeRun &&
        activeRun.trigger === "resume" &&
        activeRun.createdAt.getTime() >= occurredAt.getTime() - 10_000
      ) {
        return { runId: null as string | null, delayed: false };
      }

      const prompt = buildRestartResumePrompt(occurredAt, reason, work.summary);
      const task = await tx.task.create({
        data: {
          spaceId: computer.spaceId,
          botId: work.botId,
          threadId: work.threadId,
          userId: work.userId,
          prompt,
          status: "queued",
        },
      });
      const run = await tx.run.create({
        data: {
          spaceId: computer.spaceId,
          botId: work.botId,
          threadId: work.threadId,
          taskId: task.id,
          userId: work.userId,
          status: "queued",
          trigger: "resume",
        },
      });
      return { runId: run.id, delayed: Boolean(activeRun) };
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );

  if (!result?.runId) return { woken: false };
  await deps.events.publishSpaceChange?.(computer.spaceId, "runs");
  const at = result.delayed
    ? new Date((deps.now?.() ?? new Date()).getTime() + RESUME_QUEUED_DELAY_WHEN_BUSY_MS)
    : undefined;
  await wakeRun(deps.jobs, result.runId, at ? { at } : undefined);
  return { woken: true };
}

const STOP_REASONS: Record<string, ComputerStopReason> = {
  container_not_found: "container_missing",
  auto_recovery: "unresponsive",
  restarted_in_place: "restarted",
};

function stopReason(detail?: SandboxStopDetail | null): ComputerStopReason {
  return (detail?.error && STOP_REASONS[detail.error]) || "unknown";
}

/** Logs a stop nobody asked for. A redelivery of the same stop logs nothing new. */
export async function recordComputerStop(
  deps: { prisma: PrismaClient; events?: Pick<ThreadEvents, "publishSpaceChange"> },
  computer: Pick<RestartComputerRecord, "id" | "spaceId" | "memberBotId">,
  occurredAt: Date,
  reason: ComputerStopReason,
): Promise<void> {
  await recordComputerEvent(deps.prisma, {
    computerId: computer.id,
    spaceId: computer.spaceId,
    botId: computer.memberBotId ?? null,
    operationId: `stop:${computer.id}:${occurredAt.getTime()}`,
    kind: "stopped",
    reason,
  });
  await bestEffort(
    "announce a computer stop",
    deps.events?.publishSpaceChange?.(computer.spaceId, "computerUpdates"),
  );
}

/**
 * Records an unexpected computer restart or stop, posts a visible thread notice and banner update,
 * alerts the user, and wakes any bot whose background work was interrupted on that computer.
 */
export async function handleUnexpectedComputerRestart(
  deps: ComputerRestartDeps,
  computer: Pick<
    RestartComputerRecord,
    "id" | "spaceId" | "scope" | "userId" | "memberBotId" | "lastRestartAt" | "lastRestartReason"
  >,
  options: {
    occurredAt?: Date;
    stopDetail?: SandboxStopDetail | null;
    reason?: string;
    status?: "running" | "stopped" | "suspended";
    suppressWakeBotIds?: readonly string[];
    onlyIfHadWork?: boolean;
    wakeInterruptedBots?: boolean;
  } = {},
): Promise<{ notified: boolean; wokenBotIds: string[] }> {
  const occurredAt = options.occurredAt ?? deps.now?.() ?? new Date();
  const reason = options.reason ?? describeComputerRestartReason(options.stopDetail);
  const workItems = deps.prisma.computerBackgroundWork
    ? await deps.prisma.computerBackgroundWork.findMany({
        where: { computerId: computer.id },
        select: { id: true, botId: true, threadId: true, userId: true, summary: true },
      })
    : [];

  if (options.onlyIfHadWork && workItems.length === 0) {
    return { notified: false, wokenBotIds: [] };
  }

  await deps.prisma.computer.updateMany({
    where: { id: computer.id },
    data: {
      lastRestartAt: occurredAt,
      lastRestartReason: reason,
      restartDismissedAt: null,
    },
  });
  // The idle stop logs a computer it stopped at its active limit itself.
  if (options.stopDetail?.error !== "active_limit") {
    await recordComputerStop(deps, computer, occurredAt, stopReason(options.stopDetail));
  }

  const suppressSet = new Set(options.suppressWakeBotIds ?? []);
  const wakeAllowed = options.wakeInterruptedBots !== false;
  const wokenBotIds = new Set<string>();
  for (const item of workItems) {
    const suppressWake = !wakeAllowed || suppressSet.has(item.botId);
    const { woken } = await claimAndWakeWorkItem(
      deps,
      computer,
      item,
      occurredAt,
      reason,
      suppressWake,
    );
    if (woken) wokenBotIds.add(item.botId);
  }

  const nonceSecond = Math.floor(occurredAt.getTime() / 1000);
  await postComputerNote(
    deps,
    computer,
    `computer-restart:${computer.id}:${nonceSecond}`,
    formatRestartNote(occurredAt, reason),
  );

  await announceComputerStatus(deps, computer, options.status ?? "stopped", {
    lastRestartAt: occurredAt.toISOString(),
    lastRestartReason: reason,
  });
  await deps.events.publishRosterChange?.({ spaceIds: [computer.spaceId] });

  await sendRestartUserAlert(deps, computer, reason, wokenBotIds);

  return { notified: true, wokenBotIds: [...wokenBotIds] };
}

async function stopUnexpectedlyStoppedComputer(
  deps: ComputerRestartDeps,
  computer: RestartComputerRecord,
  stopDetail: SandboxStopDetail | null,
  machine: "kept" | "gone",
): Promise<boolean> {
  const stoppedAt = deps.now?.() ?? new Date();
  const updated = await deps.prisma.computer.updateMany({
    where: {
      id: computer.id,
      state: "running",
      maintenanceId: null,
      runningSince: computer.runningSince,
    },
    data: stoppedComputer({ machine, control: "keep" }),
  });
  if (updated.count !== 1) return false;
  if (computer.controlLeaseId) {
    await endTeachingWithLease({ events: deps.events }, computer.spaceId, computer.controlLeaseId);
  }
  await recordComputerRunEnd(deps.prisma, computer, "stopped");
  const finishedAt = parseIsoTimestamp(stopDetail?.finishedAt);
  await handleUnexpectedComputerRestart(deps, computer, {
    occurredAt: finishedAt ?? stoppedAt,
    stopDetail,
    status: "stopped",
  });
  return true;
}

async function recordInPlaceRestart(
  deps: ComputerRestartDeps,
  computer: RestartComputerRecord,
  newStartedAt: Date,
  stopDetail: SandboxStopDetail | null,
): Promise<boolean> {
  const now = deps.now?.() ?? new Date();
  const updated = await deps.prisma.computer.updateMany({
    where: {
      id: computer.id,
      state: "running",
      maintenanceId: null,
      runningSince: computer.runningSince,
      providerStartedAt: computer.providerStartedAt ?? null,
    },
    data: {
      providerStartedAt: newStartedAt,
      runningSince: now,
    },
  });
  if (updated.count !== 1) return false;
  await handleUnexpectedComputerRestart(deps, computer, {
    occurredAt: newStartedAt,
    stopDetail: stopDetail
      ? { ...stopDetail, error: stopDetail.error ?? "restarted_in_place" }
      : { error: "restarted_in_place" },
    status: "running",
  });
  return true;
}

async function refreshTrackedBackgroundWork(
  deps: ComputerReconcileDeps & { sandbox: SandboxProvider },
  computer: RestartComputerRecord,
  ref: ComputerRef,
  context: AdapterContext,
): Promise<void> {
  const workItems = await deps.prisma.computerBackgroundWork.findMany({
    where: { computerId: computer.id },
    select: { id: true, botId: true, threadId: true, runId: true },
  });
  if (workItems.length === 0) return;

  const activeRuns = await deps.prisma.run.findMany({
    where: {
      botId: { in: workItems.map((item) => item.botId) },
      status: { in: [...ACTIVE_RUN_STATUSES] },
    },
    select: { id: true, botId: true, threadId: true },
  });
  const idleItems = workItems.filter(
    (item) => !activeRuns.some((run) => run.botId === item.botId && run.threadId === item.threadId),
  );
  if (idleItems.length === 0) return;

  const [liveFds, detachedIds, codingAgent] = await Promise.all([
    deps.probeBackgroundWork(deps.sandbox, ref, computer.id, context),
    probeDetachedRunWork(
      deps.sandbox,
      ref,
      context,
      idleItems.map((item) => item.runId),
    ).catch((error: unknown) => {
      getLogger().warn("computer.detached_run_probe_failed", {
        "computer.id": computer.id,
        error,
      });
      return null;
    }),
    activeCodingAgent(deps.sandbox, ref, context, RECONCILE_IDLE_PROBE_WINDOW_MS).catch(
      (error: unknown) => {
        getLogger().warn("computer.coding_agent_probe_failed", {
          "computer.id": computer.id,
          error,
        });
        return undefined;
      },
    ),
  ]);

  if (codingAgent !== undefined) return;
  if (liveFds === "active") return;
  const finishedItems = idleItems.filter((item) => {
    if (detachedIds === null || detachedIds.has(item.runId)) {
      return false;
    }
    return liveFds === "idle";
  });
  if (finishedItems.length > 0) {
    await deps.prisma.computerBackgroundWork.deleteMany({
      where: { id: { in: finishedItems.map((item) => item.id) } },
    });
  }
}

/**
 * Reconciles computers the database thinks are `"running"` against their live sandbox runtime.
 * Detects crashes, external deletions, and in-place container restarts immediately rather than
 * waiting for the idle sweeper or the next user message.
 */
export async function reconcileRunningComputers(
  deps: ComputerReconcileDeps & { sandbox?: SandboxProvider },
  options: { batchSize?: number } = {},
): Promise<number> {
  if (!deps.sandbox || REMOTE_SANDBOX_KINDS.length === 0) return 0;
  const computers = await deps.prisma.computer.findMany({
    where: {
      state: "running",
      maintenanceId: null,
      providerRef: { not: null },
      kind: { in: REMOTE_SANDBOX_KINDS },
    },
    select: {
      id: true,
      spaceId: true,
      homeKey: true,
      kind: true,
      scope: true,
      userId: true,
      memberBotId: true,
      providerRef: true,
      runningSince: true,
      providerStartedAt: true,
      lastRestartAt: true,
      lastRestartReason: true,
      controlLeaseId: true,
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: options.batchSize ?? RECONCILE_BATCH_SIZE,
  });

  let acted = 0;
  for (const computer of computers) {
    if (!computer.providerRef || sandboxKindCapabilities(computer.kind).runsOnUserMachine) {
      continue;
    }
    const ref = toComputerRef(computer);
    const context: AdapterContext = {
      operationId: "computer-reconcile",
      traceId: computer.id,
      spaceId: computer.spaceId,
      userId: computer.userId,
      signal: new AbortController().signal,
    };

    try {
      if (deps.sandbox.inspectRuntime) {
        const status = await deps.sandbox.inspectRuntime(ref, context);
        if (!status) continue;
        if (!status.running) {
          const machine = status.error === "container_not_found" ? "gone" : "kept";
          const detail: SandboxStopDetail = {
            ...(status.finishedAt ? { finishedAt: status.finishedAt } : {}),
            ...(status.exitCode !== undefined ? { exitCode: status.exitCode } : {}),
            ...(status.oomKilled !== undefined ? { oomKilled: status.oomKilled } : {}),
            error: status.error ?? "provider_stopped",
          };
          if (await stopUnexpectedlyStoppedComputer(deps, computer, detail, machine)) {
            acted += 1;
          }
          continue;
        }
        const statusStartedAt = parseIsoTimestamp(status.startedAt);
        if (
          statusStartedAt &&
          computer.providerStartedAt &&
          Math.abs(statusStartedAt.getTime() - computer.providerStartedAt.getTime()) > 2_000
        ) {
          const detail: SandboxStopDetail = {
            ...(status.finishedAt ? { finishedAt: status.finishedAt } : {}),
            ...(status.exitCode !== undefined ? { exitCode: status.exitCode } : {}),
            ...(status.oomKilled !== undefined ? { oomKilled: status.oomKilled } : {}),
            error: status.error ?? "restarted_in_place",
          };
          if (await recordInPlaceRestart(deps, computer, statusStartedAt, detail)) {
            acted += 1;
          }
          continue;
        }
        if (statusStartedAt && !computer.providerStartedAt) {
          await deps.prisma.computer.updateMany({
            where: {
              id: computer.id,
              state: "running",
              maintenanceId: null,
              runningSince: computer.runningSince,
              providerStartedAt: null,
            },
            data: { providerStartedAt: statusStartedAt },
          });
        }
      } else if (deps.sandbox.isRunning) {
        const running = await deps.sandbox.isRunning(ref, context);
        if (!running) {
          if (
            await stopUnexpectedlyStoppedComputer(
              deps,
              computer,
              { error: "provider_stopped" },
              "kept",
            )
          ) {
            acted += 1;
          }
          continue;
        }
      }
      await refreshTrackedBackgroundWork(
        { ...deps, sandbox: deps.sandbox },
        computer,
        ref,
        context,
      );
    } catch (error) {
      if (isSandboxGoneError(error)) {
        if (
          await stopUnexpectedlyStoppedComputer(
            deps,
            computer,
            { error: "container_not_found" },
            "gone",
          )
        ) {
          acted += 1;
        }
      } else if (!isSandboxProviderOutage(error)) {
        getLogger().warn("computer reconcile inspect failed", {
          "computer.id": computer.id,
          error,
        });
      }
    }
  }
  return acted;
}

function parseIsoTimestamp(value?: string): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}
