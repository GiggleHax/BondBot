import { Trans, useLingui } from "@lingui/react/macro";
import type { ComputerStatus, ComputerStorageOverview } from "@rakazo/contracts";
import {
  COMPUTER_DISK_BYTES_PER_GIB,
  COMPUTER_DISK_DEFAULT_GB,
  COMPUTER_DISK_EXPAND_MAX_GB,
  COMPUTER_DISK_MAX_GB,
  COMPUTER_DISK_MIN_GB,
  formatStorageBytes,
} from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Slider,
} from "@rakazo/ui-web";
import { useEffect, useRef, useState } from "react";
import { Notice } from "../../../components/Notice";

interface StorageSlice {
  key: string;
  label: string;
  bytes: number;
  color: string;
  muted?: boolean;
}

function computeStorageSlices({
  t,
  driveTotalBytes,
  driveFreeBytes,
  driveUsedBytes,
  otherBotsBytes,
  selectedBytes,
  selectedExistingBytes = 0,
  selectedLabel,
  selectedColor,
  overBudget,
}: {
  t: ReturnType<typeof useLingui>["t"];
  driveTotalBytes: number | null;
  driveFreeBytes: number | null;
  driveUsedBytes: number | null;
  otherBotsBytes: number;
  selectedBytes: number;
  selectedExistingBytes?: number;
  selectedLabel: string;
  selectedColor?: string;
  overBudget: boolean;
}) {
  // If the deployment doesn't report host drive stats (e.g. remote cloud-only), show a simple
  // proportional view of existing bots + this bot so the user still sees real numbers.
  const hasDrive = driveTotalBytes !== null && driveTotalBytes > 0 && driveFreeBytes !== null;
  const existingSelected = Math.max(0, Math.min(selectedBytes, selectedExistingBytes));
  const newlyAllocated = Math.max(0, selectedBytes - existingSelected);
  const effectiveUsed =
    driveUsedBytes ?? Math.max(0, (driveTotalBytes ?? 0) - (driveFreeBytes ?? 0));
  const systemBytes = hasDrive ? Math.max(0, effectiveUsed - otherBotsBytes - existingSelected) : 0;
  const remainingFree = hasDrive ? Math.max(0, driveFreeBytes - newlyAllocated) : 0;
  const chartTotal = hasDrive
    ? Math.max(driveTotalBytes, systemBytes + otherBotsBytes + selectedBytes + remainingFree)
    : Math.max(1, otherBotsBytes + selectedBytes);

  const slices: StorageSlice[] = [
    ...(hasDrive
      ? [
          {
            key: "system",
            label: t`System & files`,
            bytes: systemBytes,
            color: "color-mix(in oklab, var(--foreground) 18%, transparent)",
          },
        ]
      : []),
    ...(otherBotsBytes > 0
      ? [
          {
            key: "other-bots",
            label: t`Other bots`,
            bytes: otherBotsBytes,
            color: "color-mix(in oklab, var(--foreground) 42%, transparent)",
          },
        ]
      : []),
    {
      key: "this-bot",
      label: selectedLabel,
      bytes: selectedBytes,
      color: overBudget ? "var(--destructive)" : (selectedColor ?? "var(--foreground)"),
    },
    ...(hasDrive
      ? [
          {
            key: "free",
            label: t`Free left`,
            bytes: remainingFree,
            color: "color-mix(in oklab, var(--foreground) 7%, transparent)",
            muted: true,
          },
        ]
      : []),
  ];

  return { slices, chartTotal };
}

export function StorageBar({
  driveTotalBytes,
  driveFreeBytes,
  driveUsedBytes,
  otherBotsBytes,
  selectedBytes,
  selectedExistingBytes = 0,
  selectedLabel,
  selectedColor,
  overBudget,
}: {
  driveTotalBytes: number | null;
  driveFreeBytes: number | null;
  driveUsedBytes: number | null;
  otherBotsBytes: number;
  selectedBytes: number;
  /** Portion of `selectedBytes` already occupying disk (subtracted from `driveUsedBytes`, not `driveFreeBytes`). */
  selectedExistingBytes?: number;
  selectedLabel: string;
  selectedColor?: string;
  overBudget: boolean;
}) {
  const { t } = useLingui();
  const { slices, chartTotal } = computeStorageSlices({
    t,
    driveTotalBytes,
    driveFreeBytes,
    driveUsedBytes,
    otherBotsBytes,
    selectedBytes,
    selectedExistingBytes,
    selectedLabel,
    selectedColor,
    overBudget,
  });

  return (
    <div data-testid="create-bot-storage-bar" className="space-y-1.5">
      <div
        role="img"
        aria-label={t`Storage breakdown`}
        className="flex h-2 w-full overflow-hidden rounded-full bg-muted/60"
      >
        {slices.map((slice) => {
          if (slice.bytes <= 0) return null;
          const widthPct = (slice.bytes / chartTotal) * 100;
          return (
            <div
              key={slice.key}
              title={`${slice.label}: ${formatStorageBytes(slice.bytes)}`}
              className="h-full transition-[width] duration-150"
              style={{ width: `${widthPct}%`, backgroundColor: slice.color }}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-caption tabular-nums text-muted-foreground">
        {slices.map((slice) => (
          <span
            key={slice.key}
            className="inline-flex min-w-0 items-center gap-1"
          >
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: slice.color }}
            />
            <span className="truncate">{slice.label}</span>
            <span className={slice.muted ? "text-muted-foreground" : "font-medium text-foreground"}>
              {formatStorageBytes(slice.bytes)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StoragePieChart({
  driveTotalBytes,
  driveFreeBytes,
  driveUsedBytes,
  otherBotsBytes,
  selectedBytes,
  selectedExistingBytes = 0,
  selectedLabel,
  selectedColor,
  overBudget,
}: {
  driveTotalBytes: number | null;
  driveFreeBytes: number | null;
  driveUsedBytes: number | null;
  otherBotsBytes: number;
  selectedBytes: number;
  /** Portion of `selectedBytes` already occupying disk (subtracted from `driveUsedBytes`, not `driveFreeBytes`). */
  selectedExistingBytes?: number;
  selectedLabel: string;
  selectedColor?: string;
  overBudget: boolean;
}) {
  const { t } = useLingui();
  const { slices, chartTotal } = computeStorageSlices({
    t,
    driveTotalBytes,
    driveFreeBytes,
    driveUsedBytes,
    otherBotsBytes,
    selectedBytes,
    selectedExistingBytes,
    selectedLabel,
    selectedColor,
    overBudget,
  });

  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div
      data-testid="storage-pie-chart"
      className="flex items-center gap-3.5 rounded-xl bg-muted/40 px-3 py-2.5"
    >
      <svg
        width={64}
        height={64}
        viewBox="0 0 64 64"
        role="img"
        aria-label={t`Storage breakdown`}
        className="shrink-0 -rotate-90"
      >
        <circle
          cx={32}
          cy={32}
          r={radius}
          fill="none"
          stroke="color-mix(in oklab, var(--foreground) 8%, transparent)"
          strokeWidth={10}
        />
        {slices.map((slice) => {
          if (slice.bytes <= 0) return null;
          const length = (slice.bytes / chartTotal) * circumference;
          const dashArray = `${length} ${Math.max(0, circumference - length)}`;
          const dashOffset = -offset;
          offset += length;
          return (
            <circle
              key={slice.key}
              cx={32}
              cy={32}
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth={10}
              strokeDasharray={dashArray}
              strokeDashoffset={dashOffset}
            />
          );
        })}
      </svg>

      <div className="min-w-0 flex-1 space-y-1">
        {slices.map((slice) => (
          <div key={slice.key} className="flex items-center justify-between gap-2 text-caption">
            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: slice.color }}
              />
              <span className="truncate">{slice.label}</span>
            </span>
            <span
              className={
                slice.muted
                  ? "shrink-0 tabular-nums text-muted-foreground"
                  : "shrink-0 font-medium tabular-nums text-foreground"
              }
            >
              {formatStorageBytes(slice.bytes)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExpandComputerStorageDialog({
  open,
  botName,
  botColor,
  computer,
  overview,
  saving,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  botName: string;
  botColor?: string;
  computer: ComputerStatus | null;
  overview: ComputerStorageOverview | null;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (limitGb: number) => void;
}) {
  const { t } = useLingui();
  const currentLimitBytes =
    computer?.storage?.limitBytes ?? COMPUTER_DISK_DEFAULT_GB * COMPUTER_DISK_BYTES_PER_GIB;
  const currentGb = Math.max(
    COMPUTER_DISK_MIN_GB,
    Math.round(currentLimitBytes / COMPUTER_DISK_BYTES_PER_GIB),
  );
  const usedBytes = computer?.storage?.usedBytes ?? null;
  const maxExpandGb = Math.min(
    COMPUTER_DISK_EXPAND_MAX_GB,
    Math.max(COMPUTER_DISK_MAX_GB, currentGb * 3),
  );
  // Allow shrinking over-allocated storage back down toward actual usage, while clamping min <= max.
  const minAdjustGb = Math.min(
    maxExpandGb,
    Math.max(
      COMPUTER_DISK_MIN_GB,
      usedBytes !== null
        ? Math.ceil(usedBytes / COMPUTER_DISK_BYTES_PER_GIB)
        : COMPUTER_DISK_MIN_GB,
    ),
  );
  const atMaxLimit = currentGb >= COMPUTER_DISK_EXPAND_MAX_GB;
  const defaultNextGb = Math.min(maxExpandGb, Math.max(minAdjustGb, currentGb + 2));

  const [limitGb, setLimitGb] = useState(defaultNextGb);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setLimitGb(defaultNextGb);
    }
    wasOpenRef.current = open;
  }, [open, defaultNextGb]);

  const driveFreeBytes = overview?.driveFreeBytes ?? computer?.storage?.hostFreeBytes ?? null;
  const driveTotalBytes = overview?.driveTotalBytes ?? computer?.storage?.hostTotalBytes ?? null;
  const driveUsedBytes =
    overview?.driveUsedBytes ??
    (driveTotalBytes !== null && driveFreeBytes !== null
      ? Math.max(0, driveTotalBytes - driveFreeBytes)
      : null);

  const requestedBytes = limitGb * COMPUTER_DISK_BYTES_PER_GIB;
  const existingBotBytes = usedBytes ?? 0;
  const neededFreeBytes = Math.max(0, requestedBytes - existingBotBytes);
  const exceedsDrive =
    limitGb > currentGb && driveFreeBytes !== null && neededFreeBytes > driveFreeBytes;
  const otherBotsBytes = Math.max(0, (overview?.botsUsedBytes ?? 0) - existingBotBytes);

  const plusTwoGb = currentGb + 2;
  const doubleGb = currentGb * 2;
  const tripleGb = currentGb * 3;
  const presets = [
    { label: t`+2 GB`, gb: plusTwoGb },
    { label: t`Double (${doubleGb} GB)`, gb: doubleGb },
    { label: t`Triple (${tripleGb} GB)`, gb: tripleGb },
  ].filter(
    (preset, index, arr) =>
      preset.gb <= maxExpandGb &&
      preset.gb > currentGb &&
      arr.findIndex((other) => other.gb === preset.gb) === index,
  );

  const canSubmit = !saving && !exceedsDrive && limitGb !== currentGb;

  return (
    <Dialog open={open} onOpenChange={(isOpen) => (!isOpen && !saving ? onCancel() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {limitGb < currentGb ? (
              <Trans>Adjust {botName}&apos;s storage</Trans>
            ) : (
              <Trans>Give {botName} more space</Trans>
            )}
          </DialogTitle>
          <DialogDescription>
            {usedBytes !== null ? (
              <Trans>
                Currently using {formatStorageBytes(usedBytes)} of{" "}
                {formatStorageBytes(currentLimitBytes)}.
                {driveFreeBytes !== null
                  ? ` ${formatStorageBytes(driveFreeBytes)} free on your drive.`
                  : ""}
              </Trans>
            ) : (
              <Trans>
                Current limit: {formatStorageBytes(currentLimitBytes)}.
                {driveFreeBytes !== null
                  ? ` ${formatStorageBytes(driveFreeBytes)} free on your drive.`
                  : ""}
              </Trans>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-body">
              <span className="font-medium text-foreground">
                <Trans>New space limit</Trans>
              </span>
              <span className="font-medium tabular-nums text-foreground">{limitGb} GB</span>
            </div>
            <Slider
              aria-label={t`New space limit`}
              data-testid="expand-storage-slider"
              min={minAdjustGb}
              max={maxExpandGb}
              step={1}
              value={limitGb}
              disabled={saving || minAdjustGb >= maxExpandGb}
              onValueChange={(next) => {
                const value = Array.isArray(next) ? next[0] : next;
                if (typeof value === "number") setLimitGb(value);
              }}
            />
            <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
              <span>{minAdjustGb} GB</span>
              <span>{maxExpandGb} GB</span>
            </div>
          </div>

          {presets.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => (
                <Button
                  key={preset.gb}
                  type="button"
                  size="sm"
                  variant={limitGb === preset.gb ? "outline" : "secondary"}
                  className={limitGb === preset.gb ? "border-foreground/50 font-medium" : undefined}
                  disabled={saving}
                  onClick={() => setLimitGb(preset.gb)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          ) : null}

          <StoragePieChart
            driveTotalBytes={driveTotalBytes}
            driveFreeBytes={driveFreeBytes}
            driveUsedBytes={driveUsedBytes}
            otherBotsBytes={otherBotsBytes}
            selectedBytes={Math.max(requestedBytes, existingBotBytes)}
            selectedExistingBytes={existingBotBytes}
            selectedLabel={botName}
            selectedColor={botColor}
            overBudget={exceedsDrive}
          />

          {exceedsDrive && driveFreeBytes !== null ? (
            <Notice tone="error">
              <Trans>
                Not enough free space on your drive. Only {formatStorageBytes(driveFreeBytes)} is
                free, so you can add at most {formatStorageBytes(driveFreeBytes)}.
              </Trans>
            </Notice>
          ) : atMaxLimit && limitGb === currentGb ? (
            <Notice tone="warning">
              <Trans>
                Already at the maximum {COMPUTER_DISK_EXPAND_MAX_GB} GB allowance. Ask {botName} in
                chat to clean up old build files or caches if you need more room.
              </Trans>
            </Notice>
          ) : (
            <p className="text-caption text-muted-foreground">
              <Trans>
                Workspaces hold browser profiles, downloads, and packages. Adjusting space takes
                effect immediately with no restart.
              </Trans>
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            type="button"
            disabled={!canSubmit}
            data-testid="confirm-expand-storage"
            onClick={() => onConfirm(limitGb)}
          >
            {saving ? (
              <Trans>Updating…</Trans>
            ) : limitGb < currentGb ? (
              <Trans>Reduce to {limitGb} GB</Trans>
            ) : (
              <Trans>Give {limitGb} GB</Trans>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
