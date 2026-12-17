import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import type { ComputerEvent, ComputerUpdate } from "@rakazo/contracts";
import { computerUpdateStages } from "@rakazo/core";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Notice } from "../../../components/Notice";
import type { LogOperation, LogStep, LogStop } from "../../../lib/computers/computer-log";
import { formatElapsed, groupLog } from "../../../lib/computers/computer-log";
import { computerUpdates } from "../../../lib/computers/computer-updates";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { errorText } from "../../../lib/query/user-error";
import { useComputerLogCopy } from "./computer-log-copy";

type Copy = ReturnType<typeof useComputerLogCopy>;

const isRunning = (update: ComputerUpdate) =>
  update.status === "running" || update.status === "queued";

function gap(from: string, to: number): number {
  return to - Date.parse(from);
}

/** The time of day something happened, in the browser's own clock format. */
function clock(at: string): string {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** One row of a card's timeline; `last` drops the line down to the next step. */
function StepRow({
  label,
  state,
  time,
  last,
}: {
  label: string;
  state: LogStep["state"];
  time: string | null;
  last: boolean;
}) {
  return (
    <li aria-current={state === "current" ? "step" : undefined} className="flex gap-2.5">
      <span className="flex w-4 shrink-0 flex-col items-center">
        {state === "done" ? (
          <Check aria-hidden="true" className="size-3.5 text-success" strokeWidth={3} />
        ) : state === "failed" ? (
          <X aria-hidden="true" className="size-3.5 text-destructive" strokeWidth={3} />
        ) : state === "current" ? (
          <Spinner
            aria-hidden
            className="size-3.5 text-status-working motion-reduce:animate-none"
          />
        ) : (
          <span
            aria-hidden="true"
            className="m-px size-3 rounded-full border-2 border-faint-foreground"
          />
        )}
        {last ? null : <span aria-hidden="true" className="my-0.5 w-0.5 flex-1 bg-border" />}
      </span>
      <span
        className={cn(
          "flex min-w-0 flex-1 justify-between gap-2",
          last ? null : "pb-2.5",
          state === "current" || state === "failed"
            ? "font-medium text-foreground"
            : "text-muted-foreground",
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        {time ? <span className="shrink-0 font-mono text-label tabular-nums">{time}</span> : null}
      </span>
    </li>
  );
}

/** A computer's name with what happened to it as separate quiet facts, and a time at the end. */
function CardHeading({
  title,
  details,
  time,
}: {
  title: string;
  details: readonly string[];
  time: string | null;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
        {details.map((detail) => (
          <span key={detail} className="shrink-0 text-muted-foreground">
            {detail}
          </span>
        ))}
      </span>
      {time ? (
        <span className="shrink-0 font-mono text-label text-muted-foreground tabular-nums">
          {time}
        </span>
      ) : null}
    </div>
  );
}

function RunningCard({ operation, copy }: { operation: LogOperation; copy: Copy }) {
  const { t } = useLingui();
  const now = useNow(1000);
  const action = operation.action === "boot" ? "update" : operation.action;
  const all = computerUpdateStages(action);
  const step = operation.steps.length;
  const total = all.length;
  const upcoming = all.slice(step);
  const label = copy.action(operation.action);
  return (
    <div className="rounded-xl border border-border bg-card p-3.5">
      <CardHeading
        title={copy.computer(operation)}
        details={step > 0 ? [label, t`step ${step} of ${total}`] : [label]}
        time={formatElapsed(gap(operation.startedAt, now))}
      />
      <ol className="mt-2.5 text-body-sm">
        {operation.steps.map((item, index) => (
          <StepRow
            key={item.stage}
            label={copy.stage(item.stage)}
            state={item.state}
            time={formatElapsed(
              item.state === "current" ? gap(item.startedAt, now) : (item.durationMs ?? 0),
            )}
            last={index === operation.steps.length - 1 && upcoming.length === 0}
          />
        ))}
        {upcoming.map((stage, index) => (
          <StepRow
            key={stage}
            label={copy.stage(stage)}
            state="pending"
            time={null}
            last={index === upcoming.length - 1}
          />
        ))}
      </ol>
    </div>
  );
}

function EndedCard({
  operation,
  copy,
  update,
}: {
  operation: LogOperation;
  copy: Copy;
  /** The server's update while it still waits on the person; Restore and Dismiss act on it. */
  update: ComputerUpdate | undefined;
}) {
  const { t } = useLingui();
  const [confirming, setConfirming] = useState(false);
  const failed = operation.status === "failed";
  const action = useSave({
    save: async (choice: "restore" | "dismiss", rpc) => {
      if (!update) return;
      if (choice === "dismiss") await computerUpdates.dismiss(update.id);
      else {
        await computerUpdates.start(update.botId, "recover", (botId) =>
          rpc.computer.recover({ botId }),
        );
        setConfirming(false);
      }
    },
    failed: t`Could not complete action`,
  });
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-3.5",
        failed ? "border-destructive/40" : "border-border",
      )}
    >
      <CardHeading
        title={copy.computer(operation)}
        details={[failed ? copy.actionFailed(operation.action) : copy.action(operation.action)]}
        time={clock(operation.startedAt)}
      />
      {operation.steps.length > 0 ? (
        <ol className="mt-2.5 text-body-sm">
          {operation.steps.map((item, index) => (
            <StepRow
              key={item.stage}
              label={copy.stage(item.stage)}
              state={item.state}
              time={item.durationMs === null ? null : formatElapsed(item.durationMs)}
              last={index === operation.steps.length - 1}
            />
          ))}
        </ol>
      ) : null}
      {operation.failure ? (
        <p className="mt-2.5 rounded-lg bg-destructive/10 px-3 py-2.5 text-body-sm text-foreground">
          {copy.failure(operation.failure.reason, operation.failure.stage)}
        </p>
      ) : null}
      {update ? (
        <div className="mt-2.5 flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={action.pending}
            onClick={() => setConfirming(true)}
          >
            <Trans>Restore last save</Trans>
          </Button>
          <ConfirmDialog
            open={confirming}
            onCancel={() => setConfirming(false)}
            title={<Trans>Restore last save?</Trans>}
            description={
              <Trans>
                The computer goes back to its last saved workspace. Unsaved work is lost.
              </Trans>
            }
            confirmDisabled={action.pending}
            onConfirm={() => action.run("restore")}
            confirmLabel={action.pending ? <Trans>Restoring…</Trans> : <Trans>Restore</Trans>}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={action.pending}
            onClick={() => action.run("dismiss")}
          >
            <Trans>Dismiss</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function CompletedLine({ operation, copy }: { operation: LogOperation; copy: Copy }) {
  const total =
    operation.endedAt === null
      ? null
      : formatElapsed(gap(operation.startedAt, Date.parse(operation.endedAt)));
  return (
    <div className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-baseline gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
      <Check aria-hidden="true" className="size-3.5 self-center text-success" strokeWidth={3} />
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 truncate font-medium text-foreground">
          {copy.computer(operation)}
        </span>
        <span className="shrink-0 text-muted-foreground">{copy.action(operation.action)}</span>
        {total ? (
          <span className="shrink-0 font-mono text-label text-muted-foreground tabular-nums">
            {total}
          </span>
        ) : null}
      </span>
      <span className="font-mono text-label text-muted-foreground tabular-nums">
        {clock(operation.startedAt)}
      </span>
    </div>
  );
}

function StopLine({ stop, copy }: { stop: LogStop; copy: Copy }) {
  const { t } = useLingui();
  const computer = copy.computer(stop);
  return (
    <div className="grid grid-cols-[1rem_minmax(0,1fr)_auto] gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
      <span aria-hidden="true" className="mt-1 size-3 rounded-sm bg-warning" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-foreground">{t`${computer} stopped`}</span>
        <span className="text-label text-muted-foreground">{copy.stop(stop.reason)}</span>
      </span>
      <span className="font-mono text-label text-muted-foreground tabular-nums">
        {clock(stop.at)}
      </span>
    </div>
  );
}

/** The Space's computer updates, recoveries, failed starts and unplanned stops, newest first. */
export function ComputerLogDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLingui();
  const copy = useComputerLogCopy();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [olderEvents, setOlderEvents] = useState<ComputerEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const log = useQuery(queries.computer.log.queryOptions({ input: {} }));
  const { updates } = useSyncExternalStore(computerUpdates.subscribe, computerUpdates.getSnapshot);
  const updateSignature = updates.map((u) => `${u.id}:${u.status}:${u.stage}`).join("|");
  const refetchLog = log.refetch;
  useEffect(() => {
    if (!open || !updateSignature) return;
    void refetchLog();
  }, [open, updateSignature, refetchLog]);
  useEffect(() => {
    if (!open) {
      setOlderEvents([]);
      setNextCursor(undefined);
    }
  }, [open]);
  const allEvents = useMemo(() => {
    const base = log.data?.events ?? [];
    if (olderEvents.length === 0) return base;
    const seen = new Set(
      base.map((e) => `${e.computerId}:${e.at}:${e.kind}:${e.operationId ?? ""}`),
    );
    return [
      ...base,
      ...olderEvents.filter(
        (e) => !seen.has(`${e.computerId}:${e.at}:${e.kind}:${e.operationId ?? ""}`),
      ),
    ];
  }, [log.data?.events, olderEvents]);
  const effectiveCursor = nextCursor === undefined ? (log.data?.nextCursor ?? null) : nextCursor;
  const loadMore = async () => {
    if (!effectiveCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await queryClient.fetchQuery(
        queries.computer.log.queryOptions({ input: { cursor: effectiveCursor } }),
      );
      setOlderEvents((prev) => [...prev, ...page.events]);
      setNextCursor(page.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  };
  const entries = log.data
    ? groupLog(allEvents, (id) => updates.some((item) => item.id === id && isRunning(item)))
    : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="computer-log-drawer"
        className="flex max-h-[88dvh] flex-col overflow-hidden sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>
            <Trans>Computer log</Trans>
          </DialogTitle>
          {log.data ? (
            <DialogDescription className="flex flex-wrap gap-x-3">
              <span>
                <Trans>Last 24 hours</Trans>
              </span>
              <span>
                <Plural value={log.data.last24h.restarts} one="# restart" other="# restarts" />
              </span>
              <span>
                <Trans>{log.data.last24h.failures} failed</Trans>
              </span>
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="rk-scroll min-h-0 flex-1 space-y-3 overflow-y-auto text-body-sm">
          {log.error ? (
            <Notice tone="error">{errorText(log.error, t`Could not load the computer log`)}</Notice>
          ) : !log.data ? (
            <div className="grid place-items-center py-10">
              <Spinner aria-label={t`Loading`} className="size-5 motion-reduce:animate-none" />
            </div>
          ) : entries.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">
              <Trans>No computer activity yet.</Trans>
            </p>
          ) : (
            entries.map((entry) =>
              "kind" in entry ? (
                <StopLine key={`${entry.computerId}:${entry.at}`} stop={entry} copy={copy} />
              ) : entry.status === "running" ? (
                <RunningCard key={entry.operationId} operation={entry} copy={copy} />
              ) : entry.status === "completed" ? (
                <CompletedLine key={entry.operationId} operation={entry} copy={copy} />
              ) : (
                <EndedCard
                  key={entry.operationId}
                  operation={entry}
                  copy={copy}
                  update={updates.find(
                    (item) => item.id === entry.operationId && item.status === "failed",
                  )}
                />
              ),
            )
          )}
          {effectiveCursor ? (
            <div className="flex justify-center pt-1 pb-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? <Spinner aria-label={t`Loading`} className="size-4" /> : null}
                <Trans>Load more</Trans>
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
