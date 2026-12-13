import { Trans, useLingui } from "@lingui/react/macro";
import type { ComputerMode, ComputerStatus, VpnProfileInfo } from "@rakazo/contracts";

export function BotStatTiles({
  selectedModelLabel,
  activeThinkingLabel,
  computerMode,
  computerStatus,
  activeVpnProfile,
  onModelClick,
}: {
  selectedModelLabel: string | null;
  activeThinkingLabel: string | null;
  computerMode: ComputerMode;
  computerStatus?: ComputerStatus | null;
  activeVpnProfile?: VpnProfileInfo;
  onModelClick: () => void;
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

  return (
    <div data-testid="bot-stat-tiles" className="grid grid-cols-3 gap-2">
      <button
        type="button"
        onClick={onModelClick}
        aria-label={t`Jump to model settings`}
        title={t`Jump to model settings`}
        className="rounded-xl bg-muted/50 px-2.5 py-2 text-left transition-colors hover:bg-muted/80"
      >
        <div className="text-label text-muted-foreground">
          <Trans>Model</Trans>
        </div>
        <div className="mt-0.5 truncate text-body-sm font-medium text-foreground">
          {selectedModelLabel ?? t`Default`}
        </div>
        {activeThinkingLabel ? (
          <div className="truncate text-label text-muted-foreground">{activeThinkingLabel}</div>
        ) : null}
      </button>
      <div className="rounded-xl bg-muted/50 px-2.5 py-2">
        <div className="text-label text-muted-foreground">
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
      <div className="rounded-xl bg-muted/50 px-2.5 py-2">
        <div className="text-label text-muted-foreground">
          {computerStatus?.diskFullPercent !== undefined ? (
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
          {computerStatus?.diskFullPercent !== undefined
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
          {computerStatus?.diskFullPercent !== undefined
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
    </div>
  );
}
