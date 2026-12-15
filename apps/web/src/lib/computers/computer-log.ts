import type { ComputerEvent, ComputerUpdate } from "@rakazo/contracts";
import { computerUpdateStages } from "@rakazo/core";

type ComputerUpdateStage = ComputerUpdate["stage"];

export type LogStep = {
  stage: ComputerUpdateStage;
  startedAt: string;
  durationMs: number | null;
  state: "done" | "current" | "failed" | "pending";
};

export type LogOperation = {
  operationId: string;
  computerId: string;
  botId: string | null;
  name: string;
  mode: "team" | "dedicated";
  action: "update" | "recover" | "boot";
  startedAt: string;
  endedAt: string | null;
  status: "running" | "completed" | "failed" | "ended";
  steps: LogStep[];
  totalSteps: number;
  failure: { stage: ComputerUpdateStage | null; reason: string } | null;
};

export type LogStop = {
  kind: "stop";
  computerId: string;
  name: string;
  mode: "team" | "dedicated";
  reason: string;
  at: string;
};

function time(at: string): number {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : 0;
}

function gap(from: string, to: string): number {
  return Math.max(0, time(to) - time(from));
}

const KIND_RANK: Record<ComputerEvent["kind"], number> = {
  started: 0,
  stage_entered: 1,
  completed: 2,
  failed: 2,
  stopped: 2,
};

const STAGE_ORDER = computerUpdateStages("update");

function stageRank(event: ComputerEvent): number {
  return event.stage ? STAGE_ORDER.indexOf(event.stage) : -1;
}

function groupOperation(
  operationId: string,
  events: readonly ComputerEvent[],
  isUpdateRunning: (operationId: string) => boolean,
): LogOperation {
  // The server sends newest first; durations need oldest first. Events written in the same
  // millisecond fall back to the order they happen in, then to the reverse of the input.
  const ordered = events
    .map((event, index) => ({ event, index }))
    .sort(
      (a, b) =>
        time(a.event.at) - time(b.event.at) ||
        KIND_RANK[a.event.kind] - KIND_RANK[b.event.kind] ||
        stageRank(a.event) - stageRank(b.event) ||
        b.index - a.index,
    )
    .map(({ event }) => event);
  const first = ordered[0] as ComputerEvent;
  const started = ordered.find((event) => event.kind === "started");
  const end = ordered.find((event) => event.kind === "completed" || event.kind === "failed");
  const action = ordered.find((event) => event.action !== null)?.action ?? "update";
  const status: LogOperation["status"] = end
    ? end.kind === "completed"
      ? "completed"
      : "failed"
    : isUpdateRunning(operationId)
      ? "running"
      : "ended";
  const endedAt = end?.at ?? null;

  const entered = ordered.filter((event) => event.kind === "stage_entered" && event.stage);
  const failedStage = end?.kind === "failed" ? end.stage : null;
  const failedIndex =
    status === "failed" && action !== "boot"
      ? failedStage
        ? entered.findLastIndex((event) => event.stage === failedStage)
        : entered.length - 1
      : -1;
  const steps: LogStep[] =
    action === "boot"
      ? []
      : entered.map((event, index) => {
          const next = ordered[ordered.indexOf(event) + 1];
          const last = index === entered.length - 1;
          const durationMs = next
            ? gap(event.at, next.at)
            : endedAt
              ? gap(event.at, endedAt)
              : null;
          // The last step of an operation that stopped without an end event never finished, so it has no duration.
          const state: LogStep["state"] =
            index === failedIndex
              ? "failed"
              : last && status === "running"
                ? "current"
                : last && status === "ended"
                  ? "pending"
                  : "done";
          return {
            stage: event.stage as ComputerUpdateStage,
            startedAt: event.at,
            durationMs,
            state,
          };
        });

  return {
    operationId,
    computerId: first.computerId,
    botId: first.botId,
    name: first.name,
    mode: first.mode,
    action,
    startedAt: (started ?? first).at,
    endedAt,
    status,
    steps,
    totalSteps: action === "boot" ? 1 : computerUpdateStages(action).length,
    failure:
      end?.kind === "failed"
        ? { stage: action === "boot" ? null : end.stage, reason: end.reason ?? "unknown" }
        : null,
  };
}

/** Folds the flat event list into one entry per operation plus one per unexpected stop, newest first. */
export function groupLog(
  events: readonly ComputerEvent[],
  isUpdateRunning: (operationId: string) => boolean,
): Array<LogOperation | LogStop> {
  const byOperation = new Map<string, ComputerEvent[]>();
  const entries: Array<{ at: number; entry: LogOperation | LogStop }> = [];
  for (const event of events) {
    if (event.kind === "stopped") {
      entries.push({
        at: time(event.at),
        entry: {
          kind: "stop",
          computerId: event.computerId,
          name: event.name,
          mode: event.mode,
          reason: event.reason ?? "unknown",
          at: event.at,
        },
      });
      continue;
    }
    const group = byOperation.get(event.operationId);
    if (group) group.push(event);
    else byOperation.set(event.operationId, [event]);
  }
  for (const [operationId, group] of byOperation) {
    const operation = groupOperation(operationId, group, isUpdateRunning);
    entries.push({ at: time(operation.startedAt), entry: operation });
  }
  return entries.sort((a, b) => b.at - a.at).map(({ entry }) => entry);
}

/** "0:28", "1:05", "1:02:03"; anything that is not a positive number of milliseconds is "0:00". */
export function formatElapsed(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}
