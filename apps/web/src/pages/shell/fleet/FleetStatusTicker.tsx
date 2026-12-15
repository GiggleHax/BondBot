import { useLingui } from "@lingui/react/macro";
import { Activity, Bell, Grid3X3, ScrollText, ShieldAlert } from "lucide-react";
import { formatElapsed } from "../../../lib/computers/computer-log";
import type { FleetOverview } from "./fleet-api";
import { formatUsd } from "./fleet-api";

/** The update or recovery running now, from the server's update list. */
type FleetRestart = {
  name: string;
  stepNumber: number;
  totalSteps: number;
  /** Null until the log has the update's start, so no time is guessed. */
  elapsedMs: number | null;
};

/**
 * Compact live fleet telemetry strip shown in the sidebar/header with one-click
 * access to Mission Control, Fleet Wall (9/16/25), the Needs You Inbox and the computer log.
 */
export function FleetStatusTicker({
  overview,
  inboxCount,
  onOpenMissionControl,
  onOpenFleetWall,
  onOpenInbox,
  onOpenLog,
  logMarker,
  restarting,
}: {
  overview: FleetOverview;
  inboxCount: number;
  onOpenMissionControl: () => void;
  onOpenFleetWall: () => void;
  onOpenInbox: () => void;
  onOpenLog: () => void;
  logMarker: boolean;
  restarting: FleetRestart | null;
}) {
  const { t } = useLingui();
  const step = restarting?.stepNumber ?? 0;
  const total = restarting?.totalSteps ?? 0;
  const needsYou = Math.max(overview.needsYouCount, inboxCount);
  const running = overview.runningCount;
  const vpnAlerts = overview.vpnAlertCount;
  const costLabel = formatUsd(overview.todayCostUsd);

  return (
    <div
      data-testid="fleet-status-ticker"
      className="@container mx-2.5 mb-2 rounded-xl border border-border/80 bg-card/80 px-2.5 py-2 shadow-xs"
    >
      <button
        type="button"
        onClick={onOpenMissionControl}
        data-testid="fleet-ticker-summary"
        className="flex w-full items-center justify-between gap-1.5 text-start text-caption leading-snug text-muted-foreground transition-colors hover:text-foreground"
        title="Open Mission Control"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${running > 0 ? "animate-pulse bg-emerald-500" : "bg-muted-foreground/40"}`}
            />
            {running} running
          </span>
          <span className={needsYou > 0 ? "font-semibold text-amber-500" : undefined}>
            {needsYou} need you
          </span>
          <span className={vpnAlerts > 0 ? "font-semibold text-rose-500" : undefined}>
            {vpnAlerts} VPN alerts
          </span>
          <span className="tabular-nums font-medium text-foreground/90">{costLabel} today</span>
        </span>
      </button>

      {restarting ? (
        <div data-testid="fleet-restarting" className="mt-1.5">
          <p className="flex min-w-0 items-center gap-1.5 text-caption leading-snug text-muted-foreground">
            <span
              data-testid="fleet-restarting-name"
              className="min-w-0 truncate font-medium text-foreground"
            >
              {restarting.name}
            </span>
            <span className="shrink-0">{t`restarting`}</span>
            <span className="shrink-0 tabular-nums">{t`step ${step} of ${total}`}</span>
            {restarting.elapsedMs === null ? null : (
              <span className="shrink-0 tabular-nums">{formatElapsed(restarting.elapsedMs)}</span>
            )}
          </p>
          <div aria-hidden="true" className="mt-1 flex gap-0.5">
            {Array.from({ length: restarting.totalSteps }, (_, index) => (
              <span
                key={index}
                data-testid="fleet-restarting-segment"
                className={`h-1 min-w-0 flex-1 rounded-full ${
                  index + 1 < restarting.stepNumber
                    ? "bg-status-working"
                    : index + 1 === restarting.stepNumber
                      ? "bg-status-working/50"
                      : "bg-muted"
                }`}
              />
            ))}
          </div>
        </div>
      ) : null}

      <div
        data-testid="fleet-ticker-actions"
        className="mt-1.5 grid grid-cols-2 gap-1 @min-[20rem]:grid-cols-4"
      >
        <button
          type="button"
          onClick={onOpenMissionControl}
          data-testid="open-mission-control-btn"
          className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg bg-muted/70 px-2 py-1 text-caption font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Activity size={12} aria-hidden="true" />
          <span className="truncate">Mission</span>
        </button>
        <button
          type="button"
          onClick={onOpenFleetWall}
          data-testid="open-fleet-wall-btn"
          className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg bg-muted/70 px-2 py-1 text-caption font-medium text-foreground transition-colors hover:bg-muted"
        >
          <Grid3X3 size={12} aria-hidden="true" />
          <span className="truncate">Wall</span>
        </button>
        <button
          type="button"
          onClick={onOpenInbox}
          data-testid="open-approvals-inbox-btn"
          className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-caption font-medium transition-colors ${
            needsYou > 0
              ? "bg-amber-500/15 text-amber-500 ring-1 ring-amber-500/35 hover:bg-amber-500/25"
              : vpnAlerts > 0
                ? "bg-rose-500/15 text-rose-500 ring-1 ring-rose-500/35 hover:bg-rose-500/25"
                : "bg-muted/70 text-foreground hover:bg-muted"
          }`}
        >
          {vpnAlerts > 0 && needsYou === 0 ? (
            <ShieldAlert size={12} aria-hidden="true" />
          ) : (
            <Bell size={12} aria-hidden="true" />
          )}
          <span className="truncate">Inbox</span>
          {needsYou > 0 ? (
            <span
              data-testid="fleet-inbox-badge"
              className="rounded-full bg-amber-500 px-1.5 text-caption font-bold leading-tight text-zinc-950 tabular-nums"
            >
              {needsYou}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={onOpenLog}
          data-testid="open-computer-log-btn"
          className="inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg bg-muted/70 px-2 py-1 text-caption font-medium text-foreground transition-colors hover:bg-muted"
        >
          <ScrollText size={12} aria-hidden="true" />
          <span className="truncate">{t`Log`}</span>
          {logMarker ? (
            <span
              data-testid="computer-log-marker"
              className="size-1.5 shrink-0 rounded-full bg-destructive"
            >
              <span className="sr-only">{t`New failure`}</span>
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}
