import type { ComputerStats, ComputerStatus, ComputerStorage } from "@rakazo/contracts";
import { formatStorageBytes } from "@rakazo/contracts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../../lib/query/query";

const GIB = 1024 ** 3;
const METER_SEGMENTS = 10;

export interface UsageReading {
  label: string;
  value: string;
  tone: string;
  /** Share from 0 to 1 for the chip's mini bar; null when unmeasured. */
  share: number | null;
}

/** Green while there is room, amber when it is getting full, red when it is about to run out. */
function usageTone(share: number): string {
  if (share >= 0.85) return "text-destructive";
  return share >= 0.6 ? "text-warning" : "text-success";
}

function segmentFill(share: number): string {
  if (share >= 0.85) return "bg-destructive";
  return share >= 0.6 ? "bg-warning" : "bg-success";
}

function SegmentedBar({ share }: { share: number }) {
  const clamped = Math.max(0, Math.min(1, share));
  const filled = clamped > 0 ? Math.max(1, Math.round(clamped * METER_SEGMENTS)) : 0;
  const tone = segmentFill(clamped);
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {Array.from({ length: METER_SEGMENTS }, (_, idx) => (
        <span
          key={idx}
          className={`h-2.5 w-1 rounded-[1px] ${idx < filled ? tone : "bg-background/25"}`}
        />
      ))}
    </span>
  );
}

export function usageReadings(
  stats: ComputerStats | null | undefined,
  storage?: ComputerStorage | null,
): UsageReading[] {
  const readings: UsageReading[] = [];
  if (stats) {
    const ramShare = stats.memoryBytes / stats.memoryLimitBytes;
    const cpuShare = stats.cpuPercent / 100;
    readings.push(
      {
        label: "RAM",
        value: `${Math.round((stats.memoryBytes / GIB) * 10) / 10} GB`,
        tone: usageTone(ramShare),
        share: ramShare,
      },
      {
        label: "CPU",
        value: `${stats.cpuPercent}%`,
        tone: usageTone(cpuShare),
        share: cpuShare,
      },
    );
  }
  if (storage) {
    const total = formatStorageBytes(storage.limitBytes);
    const share = storage.usedPercent !== null ? storage.usedPercent / 100 : null;
    readings.push({
      label: "SPACE",
      value: storage.usedPercent !== null ? `${storage.usedPercent}% · ${total}` : `— · ${total}`,
      tone: share !== null ? usageTone(share) : "text-muted-foreground",
      share,
    });
  }
  return readings;
}

/** Blue for RAM, emerald for CPU, emerald→amber→red for SPACE (or high pressure). */
function barColor(label: string, share: number | null): string {
  if (share !== null && share >= 0.85) return "bg-destructive";
  if (share !== null && share >= 0.6) return "bg-warning";
  if (label === "RAM") return "bg-status-working";
  return "bg-success";
}

function labelColor(label: string, share: number | null): string {
  if (share !== null && share >= 0.85) return "text-destructive";
  if (share !== null && share >= 0.6) return "text-warning";
  if (label === "RAM") return "text-status-working";
  return "text-success";
}

/**
 * Full-width colored RAM, CPU, and storage space telemetry strip shown below the bot header,
 * with crisp colored bars and a segmented meter breakdown on hover.
 */
export function BotUsageLine({
  botId,
  computer,
  onExpandDisk,
}: {
  botId: string;
  computer: ComputerStatus | null;
  onExpandDisk?: () => void;
}) {
  const ownedComputer = computer?.botId === botId ? computer : null;
  const running = ownedComputer?.state === "running";
  const storage = ownedComputer?.storage ?? null;
  const queries = useSpaceQueries();
  const { data } = useQuery({
    ...queries.computer.stats.queryOptions({ input: { botId } }),
    enabled: running,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const liveStats = running ? data : undefined;
  const readings = usageReadings(liveStats, storage);
  if (readings.length === 0) return null;

  const limitGb = liveStats ? Math.round((liveStats.memoryLimitBytes / GIB) * 10) / 10 : 0;
  const usedGb = liveStats ? Math.round((liveStats.memoryBytes / GIB) * 10) / 10 : 0;
  const ramShare = liveStats ? liveStats.memoryBytes / liveStats.memoryLimitBytes : 0;
  const cpuShare = liveStats ? liveStats.cpuPercent / 100 : 0;
  const spaceShare = storage?.usedPercent != null ? storage.usedPercent / 100 : 0;
  const spaceLow = storage?.usedPercent != null && storage.usedPercent >= 60;
  const spaceCritical = storage?.usedPercent != null && storage.usedPercent >= 85;

  const summaryParts: string[] = [];
  if (liveStats) {
    summaryParts.push(`Memory ${usedGb} / ${limitGb} GB`, `CPU ${liveStats.cpuPercent}%`);
  }
  if (storage) {
    summaryParts.push(
      storage.usedBytes !== null && storage.usedPercent !== null
        ? `Space ${formatStorageBytes(storage.usedBytes)} / ${formatStorageBytes(storage.limitBytes)} (${storage.usedPercent}%)`
        : `Space ${formatStorageBytes(storage.limitBytes)} allowance`,
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            data-testid="bot-usage"
            aria-label={`This bot's computer. ${summaryParts.join(", ")}.`}
            className={`w-full rounded-xl border px-3 py-2.5 text-label tabular-nums outline-none ${
              spaceCritical
                ? "border-destructive/40 bg-destructive/10"
                : spaceLow
                  ? "border-warning/45 bg-warning/10"
                  : "border-border bg-muted/50"
            }`}
          />
        }
      >
        <div
          className={`grid gap-2.5 ${
            readings.length === 3
              ? "grid-cols-3"
              : readings.length === 2
                ? "grid-cols-2"
                : "grid-cols-1"
          }`}
        >
          {readings.map((reading) => {
            const barShare = reading.share === null ? 0 : Math.max(0, Math.min(1, reading.share));
            const barPercent = barShare > 0 ? Math.max(4, Math.round(barShare * 100)) : 0;
            const labelTone = labelColor(reading.label, reading.share);
            const fillTone = barColor(reading.label, reading.share);
            return (
              <div key={reading.label} className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between gap-1 leading-tight">
                  <span className={`font-semibold ${labelTone}`}>{reading.label}</span>
                  <span className="truncate font-semibold text-foreground">{reading.value}</span>
                </div>
                <div
                  aria-hidden="true"
                  className="h-1 w-full overflow-hidden rounded-full bg-foreground/12"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${fillTone}`}
                    style={{ width: `${barPercent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {spaceLow && storage && onExpandDisk ? (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/60 pt-2">
            <span className={`text-caption ${spaceCritical ? "text-destructive" : "text-warning"}`}>
              {storage.usedBytes !== null
                ? `${formatStorageBytes(Math.max(0, storage.limitBytes - storage.usedBytes))} free of ${formatStorageBytes(storage.limitBytes)}`
                : `${formatStorageBytes(storage.limitBytes)} allowance`}
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onExpandDisk();
              }}
              className={`rounded-md border px-2 py-0.5 text-caption font-medium transition-colors hover:bg-accent ${
                spaceCritical
                  ? "border-destructive/45 text-destructive"
                  : "border-warning/45 text-warning"
              }`}
            >
              Adjust space
            </button>
          </div>
        ) : null}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex-col items-stretch gap-1.5 px-3 py-2">
        {liveStats ? (
          <>
            <div className="flex items-center justify-between gap-3 tabular-nums">
              <span className="opacity-75">RAM</span>
              <SegmentedBar share={ramShare} />
              <span className="font-medium">
                {usedGb} / {limitGb} GB
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 tabular-nums">
              <span className="opacity-75">CPU</span>
              <SegmentedBar share={cpuShare} />
              <span className="font-medium">{liveStats.cpuPercent}%</span>
            </div>
          </>
        ) : null}
        {storage ? (
          <div className="flex items-center justify-between gap-3 tabular-nums">
            <span className="opacity-75">SPACE</span>
            <SegmentedBar share={spaceShare} />
            <span className="font-medium">
              {storage.usedBytes !== null && storage.usedPercent !== null
                ? `${formatStorageBytes(storage.usedBytes)} / ${formatStorageBytes(storage.limitBytes)} (${storage.usedPercent}%)`
                : `${formatStorageBytes(storage.limitBytes)} allowance`}
            </span>
          </div>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}
