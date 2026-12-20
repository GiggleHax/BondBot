// Local addition (BondBot): the bot panel's Network card. Where the bot's traffic comes out and
// how it gets there, with the IP address redacted until explicitly revealed.
import { Button, cn, Tooltip, TooltipContent, TooltipTrigger, useCopyText } from "@rakazo/ui-web";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Monitor,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { CountryFlag } from "../CountryFlag";
import { countryNameFor, vpnProfileLabel } from "./vpn-labels";

function StatusBadge({
  label,
  className,
  onClick,
  disabled,
  children,
}: {
  label: string;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const trigger = onClick ? (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-label font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
    >
      {children}
    </button>
  ) : (
    <span
      title={label}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-label font-medium outline-none",
        className,
      )}
    >
      {children}
      <span className="sr-only">{label}</span>
    </span>
  );

  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

export function BotNetworkCard({
  botId,
  vpn,
  changeVpn,
}: {
  botId: string;
  vpn: ComputerVpnController;
  /** The VPN picker, opened from the card's button. */
  changeVpn?: (trigger: React.ReactElement) => ReactNode;
}) {
  const [copied, copy] = useCopyText();
  const [ipRevealed, setIpRevealed] = useState(false);
  useEffect(() => {
    setIpRevealed(false);
  }, [botId]);
  const overview = vpn.overview;
  const status = overview?.supported ? overview.bots[botId] : undefined;
  if (!overview || !status) return null;

  const profile = overview.profiles.find((entry) => entry.id === status.vpnProfile);
  const exitIp =
    status.exitIp ??
    (status.state === "direct" || status.state === "fallback" ? overview.hostIp : null);
  const country =
    status.exitCountry ??
    (status.state === "vpn" ? profile?.countryCode : null) ??
    (status.state === "direct" || status.state === "fallback" ? overview.hostCountry : null);
  const [route, routeDetail] =
    status.state === "vpn"
      ? ["VPN", profile ? vpnProfileLabel(profile) : null]
      : status.state === "starting"
        ? ["Connecting", profile ? vpnProfileLabel(profile) : null]
        : status.state === "fallback"
          ? ["VPN down", "server's own IP"]
          : status.state === "blocked"
            ? ["Offline", "Kill Switch"]
            : status.state === "stopped"
              ? ["Asleep", `wakes on ${profile ? vpnProfileLabel(profile) : "Direct"}`]
              : ["Direct", "server's own IP"];
  const fallbackLabels = (status.fallbackProfiles ?? [])
    .map((id) => overview.profiles.find((entry) => entry.id === id))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .map(vpnProfileLabel);
  const canToggleKillSwitch = Boolean(overview.killSwitchAvailable && status.vpnProfile);
  const killSwitchBusy = vpn.pendingBotId === botId;
  const killSwitchLabel = status.vpnLocked
    ? "Kill Switch on: never online without the VPN"
    : "Kill Switch off";
  const backupsLabel = fallbackLabels.length
    ? `Backups: ${fallbackLabels.join(", ")} (${status.autoFallback ? "auto" : "ask first"})`
    : "No backup VPNs (ask before switching)";
  const computerModeLabel =
    status.computerMode === "team" ? "Team computer (shares its IP)" : "Own computer";

  const dotTone =
    status.state === "vpn"
      ? "bg-success"
      : status.state === "fallback" || status.state === "direct"
        ? "bg-warning"
        : status.state === "blocked"
          ? "bg-destructive"
          : "bg-muted-foreground/50";

  return (
    <div
      data-testid="bot-network-card"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-body-sm">
        {country ? (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground"
            title={countryNameFor(country)}
          >
            <CountryFlag code={country} />
            <span>{countryNameFor(country)}</span>
          </span>
        ) : null}
        {exitIp ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <span
              className={cn(
                "truncate font-mono tabular-nums",
                ipRevealed ? "text-foreground" : "tracking-wider text-muted-foreground",
              )}
              data-testid="bot-network-ip"
            >
              {ipRevealed ? exitIp : "•••.•••.•••.•••"}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              data-testid="bot-network-ip-toggle"
              aria-label={ipRevealed ? "Hide IP address" : "Show IP address"}
              title={ipRevealed ? "Hide IP address" : "Show IP address"}
              onClick={() => setIpRevealed((current) => !current)}
            >
              {ipRevealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Copy IP address"
              onClick={() => void copy(exitIp)}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
          </span>
        ) : (
          <span className="text-muted-foreground">
            {status.state === "stopped" ? "Computer asleep" : "No public IP"}
          </span>
        )}
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dotTone)} />
          <span
            className={cn(
              "shrink-0 font-medium",
              status.state === "vpn" && "text-success",
              (status.state === "fallback" || status.state === "direct") && "text-warning",
              status.state === "blocked" && "text-foreground",
            )}
          >
            {route}
          </span>
          {routeDetail ? (
            <span className="truncate text-muted-foreground">{routeDetail}</span>
          ) : null}
          {profile?.latencyMs != null ? (
            <span className="shrink-0 text-label text-muted-foreground tabular-nums">
              {profile.latencyMs}ms
            </span>
          ) : null}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <StatusBadge
          label={killSwitchLabel}
          disabled={killSwitchBusy}
          onClick={
            canToggleKillSwitch
              ? () =>
                  void vpn.setBotVpn({
                    botId,
                    profile: status.vpnProfile,
                    locked: !status.vpnLocked,
                    fallbackProfiles: status.fallbackProfiles,
                    autoFallback: status.autoFallback,
                  })
              : undefined
          }
          className={
            status.vpnLocked
              ? "bg-success/15 text-success hover:bg-success/25"
              : "bg-background/60 text-muted-foreground hover:bg-background"
          }
        >
          {status.vpnLocked ? (
            <ShieldCheck className="size-3.5" aria-hidden />
          ) : (
            <ShieldOff className="size-3.5" aria-hidden />
          )}
        </StatusBadge>

        {status.vpnProfile ? (
          <StatusBadge label={backupsLabel} className="bg-background/60 text-muted-foreground">
            <RefreshCw className="size-3.5" aria-hidden />
            <span className="tabular-nums">{fallbackLabels.length}</span>
          </StatusBadge>
        ) : null}

        <StatusBadge label={computerModeLabel} className="bg-background/60 text-muted-foreground">
          {status.computerMode === "team" ? (
            <Users className="size-3.5" aria-hidden />
          ) : (
            <Monitor className="size-3.5" aria-hidden />
          )}
        </StatusBadge>

        {changeVpn
          ? changeVpn(
              <Button variant="outline" size="xs" className="ms-0.5 text-label">
                Change VPN
              </Button>,
            )
          : null}
      </div>
    </div>
  );
}
