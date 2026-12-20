import type { ComputerStats, ComputerStatus, ComputerStorage } from "@rakazo/contracts";
import { formatStorageBytes } from "@rakazo/contracts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../../lib/query/query";

const GIB = 1024 ** 3;
const LED_SEGMENTS = 5;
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

function SegmentedBar({
  share,
  segments = METER_SEGMENTS,
  compact = false,
}: {
  share: number | null;
  segments?: number;
  compact?: boolean;
}) {
  const clamped = share === null ? 0 : Math.max(0, Math.min(1, share));
  const filled = clamped > 0 ? Math.max(1, Math.round(clamped * segments)) : 0;
  const tone = segmentFill(clamped);
  const emptyClass = compact ? "bg-foreground/12" : "bg-background/25";
  const barClass = compact ? "h-2 w-[3px]" : "h-2.5 w-1";
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {Array.from({ length: segments }, (_, idx) => (
        <span
          key={idx}
          className={`${barClass} rounded-[1px] ${idx < filled ? tone : emptyClass}`}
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

/**
 * Compact inline segmented-LED RAM, CPU, and storage chips shown directly below the bot's name,
 * color-coded green / yellow / red with a detailed breakdown on hover.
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
            title={`This bot's computer. ${summaryParts.join(", ")}.`}
            className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-label tabular-nums outline-none"
          />
        }
      >
        {readings.map((reading) => {
          const isSpace = reading.label === "SPACE";
          const clickableSpace = isSpace && Boolean(onExpandDisk);
          const chipTone =
            reading.share !== null && reading.share >= 0.85
              ? "border-destructive/40 bg-destructive/10"
              : reading.share !== null && reading.share >= 0.6
                ? "border-warning/45 bg-warning/10"
                : "border-border/60 bg-muted/50";
          const content = (
            <>
              <span className="font-semibold text-muted-foreground">{reading.label}</span>
              <SegmentedBar share={reading.share} segments={LED_SEGMENTS} compact />
              <span className={`font-semibold ${reading.tone}`}>{reading.value}</span>
            </>
          );
          if (clickableSpace) {
            return (
              <button
                key={reading.label}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onExpandDisk?.();
                }}
                aria-label="Adjust computer storage"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors hover:bg-accent ${chipTone}`}
              >
                {content}
              </button>
            );
          }
          return (
            <span
              key={reading.label}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 ${chipTone}`}
            >
              {content}
            </span>
          );
        })}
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
