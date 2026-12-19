import { Trans, useLingui } from "@lingui/react/macro";
import type { ComputerMode, ComputerStatus, VpnProfileInfo } from "@rakazo/contracts";
import { formatStorageBytes } from "@rakazo/contracts";

export function BotStatTiles({
  selectedModelLabel,
  activeThinkingLabel,
  computerMode,
  computerStatus,
  activeVpnProfile,
  onModelClick,
  onExpandDisk,
  hideStorage = false,
  hideTunnel = false,
}: {
  selectedModelLabel: string | null;
  activeThinkingLabel: string | null;
  computerMode: ComputerMode;
  computerStatus?: ComputerStatus | null;
  activeVpnProfile?: VpnProfileInfo;
  onModelClick: () => void;
  onExpandDisk?: () => void;
  hideStorage?: boolean;
  hideTunnel?: boolean;
}) {
  const { t } = useLingui();
  const controlLabel =
    computerStatus?.controlHolder === "user"
      ? t`You`
      : computerStatus?.controlHolder === "bot"
        ? t`Bot`
        : computerStatus?.state === "running"
          ? t`Idle`
          : computerStatus?.state === "booting"
            ? t`Starting`
            : t`Asleep`;
  const hasScreenDims =
    computerStatus &&
    !computerStatus.runsOnUserMachine &&
    computerStatus.screenWidth > 0 &&
    computerStatus.screenHeight > 0;
  const storage = hideStorage ? null : computerStatus?.storage;
  const storageTitle = storage
    ? storage.usedBytes !== null
      ? t`${formatStorageBytes(storage.usedBytes)} of ${formatStorageBytes(storage.limitBytes)} used${storage.usedPercent !== null ? ` (${storage.usedPercent}%)` : ""}. Click to adjust storage.`
      : t`${formatStorageBytes(storage.limitBytes)} storage allowance. Click to adjust storage.`
    : undefined;

  const showStatusTile = Boolean(
    (!hideTunnel && activeVpnProfile) || computerStatus?.lastRestartAt,
  );
  const fourTiles = Boolean(storage && showStatusTile);

  return (
    <div
      data-testid="bot-stat-tiles"
      className={`grid gap-2 ${fourTiles || !storage ? "grid-cols-2" : "grid-cols-3"}`}
    >
      <button
        type="button"
        onClick={onModelClick}
        aria-label={t`Jump to model settings`}
        title={t`Jump to model settings`}
        className="rounded-xl border-l-2 border-status-working bg-status-working/10 px-2.5 py-2 text-left transition-colors hover:bg-status-working/15"
      >
        <div className="text-label text-status-working">
          <Trans>Model</Trans>
        </div>
        <div className="mt-0.5 truncate text-body-sm font-medium text-foreground">
          {selectedModelLabel ?? t`Default`}
        </div>
        {activeThinkingLabel ? (
          <div className="truncate text-label text-muted-foreground">{activeThinkingLabel}</div>
        ) : null}
      </button>
      <div className="rounded-xl border-l-2 border-success bg-success/10 px-2.5 py-2">
        <div className="text-label text-success">
          <Trans>Control</Trans>
        </div>
        <div className="mt-0.5 truncate text-body-sm font-medium text-foreground">
          {controlLabel}
        </div>
        <div className="truncate text-label text-muted-foreground tabular-nums">
          {hasScreenDims
            ? `${computerStatus.screenWidth}×${computerStatus.screenHeight}`
            : computerMode === "dedicated"
              ? t`Own`
              : t`Team`}
        </div>
      </div>
      {storage ? (
        <button
          type="button"
          disabled={!onExpandDisk}
          onClick={onExpandDisk}
          aria-label={t`Adjust computer storage`}
          title={storageTitle}
          className="rounded-xl bg-muted/50 px-2.5 py-2 text-left transition-colors enabled:hover:bg-muted/80"
        >
          <div className="text-label text-muted-foreground">
            <Trans>Storage</Trans>
          </div>
          <div className="mt-0.5 truncate text-body-sm font-medium text-foreground tabular-nums">
            {storage.usedBytes !== null
              ? `${formatStorageBytes(storage.usedBytes)} / ${formatStorageBytes(storage.limitBytes)}`
              : formatStorageBytes(storage.limitBytes)}
          </div>
          <div className="truncate text-label text-muted-foreground tabular-nums">
            {storage.usedBytes !== null
              ? storage.usedBytes >= storage.limitBytes
                ? t`limit reached`
                : t`${formatStorageBytes(storage.limitBytes - storage.usedBytes)} free`
              : t`allowance`}
          </div>
        </button>
      ) : null}
      {(!storage && !hideStorage) || (!hideTunnel && showStatusTile) ? (
        <div className="rounded-xl bg-muted/50 px-2.5 py-2">
          <div className="text-label text-muted-foreground">
            {!storage && computerStatus?.diskFullPercent !== undefined ? (
              <Trans>Disk</Trans>
            ) : activeVpnProfile ? (
              <Trans>Tunnel</Trans>
            ) : (
              <Trans>Computer</Trans>
            )}
          </div>
          <div
            className="mt-0.5 truncate text-body-sm font-medium text-foreground tabular-nums"
            title={computerStatus?.lastRestartReason}
          >
            {!storage && computerStatus?.diskFullPercent !== undefined
              ? `${computerStatus.diskFullPercent}%`
              : activeVpnProfile?.latencyMs != null
                ? `${activeVpnProfile.latencyMs} ms`
                : activeVpnProfile
                  ? activeVpnProfile.up
                    ? t`Up`
                    : t`Down`
                  : computerStatus?.lastRestartAt
                    ? t`Restarted`
                    : computerMode === "dedicated"
                      ? t`Own`
                      : t`Team`}
          </div>
          <div
            className="truncate text-label text-muted-foreground tabular-nums"
            title={computerStatus?.lastRestartReason}
          >
            {!storage && computerStatus?.diskFullPercent !== undefined
              ? t`used`
              : activeVpnProfile?.handshakeAgeSec != null
                ? t`hs ${activeVpnProfile.handshakeAgeSec}s`
                : computerStatus?.lastRestartAt
                  ? (computerStatus.lastRestartReason ?? t`restarted`)
                  : computerStatus?.state === "error"
                    ? t`unavailable`
                    : (computerStatus?.state ?? t`ready`)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
