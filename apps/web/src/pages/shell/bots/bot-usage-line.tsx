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

/**
 * Compact inline RAM, CPU, and storage space chips shown next to the bot name, each with a
 * built-in mini usage bar and a segmented meter breakdown on hover.
 */
export function BotUsageLine({
  botId,
  computer,
}: {
  botId: string;
  computer: ComputerStatus | null;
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
          <span
            data-testid="bot-usage"
            title={`This bot's computer. ${summaryParts.join(", ")}.`}
            className="inline-flex flex-wrap items-center gap-1.5 text-label tabular-nums outline-none"
          />
        }
      >
        {readings.map((reading) => {
          const barShare = reading.share === null ? 0 : Math.max(0, Math.min(1, reading.share));
          const barPercent = barShare > 0 ? Math.max(2, Math.round(barShare * 100)) : 0;
          return (
            <span
              key={reading.label}
              className="inline-flex flex-col gap-0.5 rounded-md bg-muted/70 px-1.5 py-0.5 ring-1 ring-border/50"
            >
              <span className="inline-flex items-center gap-1 leading-tight">
                <span className="text-muted-foreground">{reading.label}</span>
                <span className={`font-medium ${reading.tone}`}>{reading.value}</span>
              </span>
              <span
                aria-hidden="true"
                className="h-0.5 w-full overflow-hidden rounded-full bg-foreground/15"
              >
                <span
                  className={`block h-full rounded-full ${reading.share === null ? "" : segmentFill(barShare)}`}
                  style={{ width: `${barPercent}%` }}
                />
              </span>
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
