import { useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import type { ComputerUpdate } from "@rakazo/contracts";
import { computerUpdateStages } from "@rakazo/core";
import { Button } from "@rakazo/ui-web";
import { ScrollText } from "lucide-react";
import { formatElapsed } from "../../../lib/computers/computer-log";
import { useComputerLogCopy } from "../fleet/computer-log-copy";

export type ComputerLogRowProps = {
  onOpen: () => void;
  /** A failure newer than the last time the log was opened. */
  logMarker: boolean;
  /** The log has recorded at least one event. */
  hasEvents: boolean;
  /** The update or recovery running or queued now, from the server's update list. */
  update: ComputerUpdate | null;
  /** When the log recorded that update's start; null until it has, so no time is guessed. */
  startedAt: string | null;
};

/**
 * The way into the computer log, with a running restart's step and time under it. Shown only
 * when there is something real to open or watch; the elapsed time ticks here, not in the sidebar.
 */
export function ComputerLogRow({
  onOpen,
  logMarker,
  hasEvents,
  update,
  startedAt,
}: ComputerLogRowProps) {
  const { t } = useLingui();
  const copy = useComputerLogCopy();
  const now = useNow(update && startedAt ? 1000 : null);
  if (!hasEvents && !update && !logMarker) return null;
  const stages = update ? computerUpdateStages(update.action) : [];
  // A queued update has entered no step yet, so it shows none.
  const step = update && update.status !== "queued" ? stages.indexOf(update.stage) + 1 : 0;
  const total = stages.length;
  return (
    <div data-testid="computer-log-row" className="mx-2.5 flex min-w-0 flex-col gap-1">
      <Button
        variant="ghost"
        size="sm"
        data-testid="open-computer-log-btn"
        onClick={onOpen}
        className="w-fit gap-1.5 font-normal text-muted-foreground"
      >
        <ScrollText aria-hidden="true" strokeWidth={1.75} />
        {t`Log`}
        {logMarker ? (
          <span
            data-testid="computer-log-marker"
            className="size-1.5 shrink-0 rounded-full bg-destructive"
          >
            <span className="sr-only">{t`New failure`}</span>
          </span>
        ) : null}
      </Button>
      {update ? (
        <div data-testid="computer-log-restarting" className="px-2.5 pb-1">
          <p className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <span
              data-testid="computer-log-restarting-name"
              className="min-w-0 truncate font-medium text-foreground"
            >
              {copy.computer(update)}
            </span>
            <span className="shrink-0">{t`restarting`}</span>
            {step > 0 ? (
              <span className="shrink-0 tabular-nums">{t`step ${step} of ${total}`}</span>
            ) : null}
            {startedAt ? (
              <span className="shrink-0 tabular-nums">
                {formatElapsed(now - Date.parse(startedAt))}
              </span>
            ) : null}
          </p>
          <div aria-hidden="true" className="mt-1 flex gap-0.5">
            {stages.map((stage, index) => (
              <span
                key={stage}
                data-testid="computer-log-segment"
                className={`h-1 min-w-0 flex-1 rounded-full ${
                  index + 1 < step
                    ? "bg-status-working"
                    : index + 1 === step
                      ? "bg-status-working/50"
                      : "bg-muted"
                }`}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
