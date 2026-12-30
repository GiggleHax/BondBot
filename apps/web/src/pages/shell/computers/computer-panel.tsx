import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Bot, ComputerStatus } from "@rakazo/contracts";
import { formatStorageBytes } from "@rakazo/contracts";
import { backupLimitNotice, computerPreviewPlaceholder } from "@rakazo/i18n/computer-preview";
import { BotAvatar, Button, Disclosure } from "@rakazo/ui-web";
import { HardDrive, Loader2, Maximize2, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { ComputerRestartButton } from "../../../components/computers/ComputerRestartButton";
import { ComputersUnavailableHint } from "../../../components/computers/ComputersUnavailableHint";
import { ScreenFpsBadge, useScreenFps } from "../../../components/computers/ScreenFpsBadge";
import { runsOnUserMachine } from "../../../lib/computers/computer-sandbox";
import { screenFrames, screenIframeSandbox } from "../../../lib/computers/computer-screen";
import { fadeIn } from "../../../lib/motion/quiet-motion";
import {
  ComputerWakeState,
  DesktopKindEmptyState,
  resolveOwnedComputerScreen,
} from "./computer-view";

type ComputerPanelProps = {
  bot: Bot;
  computer: ComputerStatus | null;
  computerOpen: boolean;
  /** The screen is docked above the chat, so the preview here stays empty. */
  shownAbove?: boolean;
  embeddedScreenUrl: string | null;
  /** True while the mounted iframe is still handshaking its live display. */
  screenConnecting?: boolean;
  onScreenFrameLoad?: () => void;
  /** Bot that owns `embeddedScreenUrl`; mismatches stay hidden across bot switches. */
  screenBotId?: string | null;
  /** Changes to load the screen again in a new frame. */
  screenFrameKey?: string;
  heldScreen?: { url: string; key: string } | null;
  screenFrameRef: (frame: HTMLIFrameElement | null) => void;
  computerScreenError: ReactNode;
  computerBooting: ReactNode;
  booting: boolean;
  showingRecoveryHint: boolean;
  showComputerRecoveryHint: boolean;
  sandboxProvider?: string | null;
  onRecovered: (sandboxProvider: string) => void;
  onRecoveryDismissed: () => void;
  onOpenComputerSettings?: () => void;
  /** Starts an asleep computer where it is. */
  onWake: () => void;
  /** Opens the full window. */
  onOpen: () => void;
  /** Takes control of the computer directly inside the side panel preview. */
  onTakeControl?: () => void;
  /** Releases active user control from the side panel preview. */
  onRelease?: () => void;
  hasControl?: boolean;
  takingControl?: boolean;
  onComputerRestarted?: () => Promise<void>;
  cleaningUpBackup?: boolean;
  onCleanUpBackup?: (prompt: string) => void;
  cleaningUpDisk?: boolean;
  onCleanUpDisk?: () => void;
  onDismissDiskWarning?: () => void;
  onExpandDisk?: () => void;
  onDismissRestartNotice?: () => void;
};

function formatRestartTime(iso?: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ComputerPanel({
  cleaningUpBackup,
  onCleanUpBackup,
  cleaningUpDisk,
  onCleanUpDisk,
  onDismissDiskWarning,
  onExpandDisk,
  onDismissRestartNotice,
  ...props
}: ComputerPanelProps) {
  const owned = resolveOwnedComputerScreen(
    props.bot.id,
    props.computer,
    props.embeddedScreenUrl,
    props.screenBotId,
    props.heldScreen,
  );
  const backup = owned.computer?.backupLimit && backupLimitNotice(owned.computer.backupLimit);
  const restartTime = formatRestartTime(owned.computer?.lastRestartAt);
  const restartReason = owned.computer?.lastRestartReason;
  const storage = owned.computer?.storage;
  const percent = owned.computer?.diskFullPercent;
  const showWarning = Boolean(storage?.warning || storage?.hostLow || percent !== undefined);
  const warn = showWarning && onCleanUpDisk && onDismissDiskWarning;
  const botNearLimit = Boolean(storage?.warning);
  const hostLow = !botNearLimit && Boolean(storage?.hostLow);
  const hostUsedBytes =
    storage?.hostTotalBytes != null && storage.hostFreeBytes != null
      ? Math.max(0, storage.hostTotalBytes - storage.hostFreeBytes)
      : null;
  const hostUsedPercent =
    hostUsedBytes !== null && storage?.hostTotalBytes
      ? Math.min(100, Math.round((hostUsedBytes / storage.hostTotalBytes) * 100))
      : null;
  const barShare = botNearLimit
    ? storage?.usedBytes != null && storage.limitBytes > 0
      ? Math.min(100, Math.round((storage.usedBytes / storage.limitBytes) * 100))
      : (storage?.usedPercent ?? percent ?? 90)
    : hostLow && hostUsedPercent !== null
      ? hostUsedPercent
      : (percent ?? null);

  // The preview keeps its place either way, so the warning never remounts the live screen.
  return (
    <>
      <ComputerPreview
        {...props}
        computer={owned.computer}
        embeddedScreenUrl={owned.embeddedScreenUrl}
        heldScreen={owned.heldScreen}
      />
      {restartReason || owned.computer?.lastRestartAt ? (
        <div
          data-testid="computer-restart-notice"
          className="mt-2 flex items-start gap-2 rounded-[14px] border border-warning/40 py-1.5 ps-3 pe-1.5 text-body"
        >
          <RotateCcw
            aria-hidden
            size={15}
            strokeWidth={1.9}
            className="mt-0.5 shrink-0 text-warning"
          />
          <span className="min-w-0 flex-1 text-body-sm">
            <span className="font-medium text-foreground">
              {restartTime ? (
                <Trans>Restarted at {restartTime}</Trans>
              ) : (
                <Trans>Computer restarted</Trans>
              )}
            </span>
            {restartReason ? (
              <span className="text-muted-foreground">: {restartReason}</span>
            ) : null}
          </span>
          {onDismissRestartNotice ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Dismiss`}
              onClick={onDismissRestartNotice}
            >
              <X size={15} aria-hidden />
            </Button>
          ) : null}
        </div>
      ) : null}
      {backup && (
        <div
          role="status"
          data-testid="computer-backup-warning"
          className="mt-2 flex items-start gap-2 rounded-[14px] border border-warning/40 px-3 py-2 text-body"
        >
          <HardDrive
            aria-hidden
            size={15}
            strokeWidth={1.9}
            className="mt-0.5 shrink-0 text-warning"
          />
          <Disclosure
            summary={backup.summary}
            className="min-w-0 flex-1"
            summaryClassName="w-full justify-between"
            contentClassName="space-y-2 pt-1.5 text-muted-foreground"
          >
            <p>{backup.start}</p>
            {onCleanUpBackup && (
              <Button
                variant="secondary"
                size="sm"
                disabled={cleaningUpBackup}
                onClick={() => onCleanUpBackup(backup.prompt)}
              >
                <Trans>Ask bot to clean up</Trans>
              </Button>
            )}
          </Disclosure>
        </div>
      )}
      {warn && (
        <div
          data-testid="computer-disk-warning"
          className="mt-2 space-y-2 rounded-[14px] border border-warning/40 px-3 py-2 text-body"
        >
          <div className="flex items-start gap-2">
            <HardDrive
              aria-hidden
              size={15}
              strokeWidth={1.9}
              className="mt-0.5 shrink-0 text-warning"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-medium text-foreground">
                {botNearLimit && storage ? (
                  storage.usedBytes !== null ? (
                    <Trans>
                      Bot storage at {formatStorageBytes(storage.usedBytes)} of{" "}
                      {formatStorageBytes(storage.limitBytes)}
                      {storage.usedPercent !== null ? ` (${storage.usedPercent}%)` : ""}
                    </Trans>
                  ) : (
                    <Trans>Bot storage near {formatStorageBytes(storage.limitBytes)} limit</Trans>
                  )
                ) : hostLow && storage ? (
                  storage.hostFreeBytes !== null ? (
                    storage.hostTotalBytes !== null ? (
                      <Trans>
                        Host drive low ({formatStorageBytes(storage.hostFreeBytes)} free of{" "}
                        {formatStorageBytes(storage.hostTotalBytes)})
                      </Trans>
                    ) : (
                      <Trans>
                        Host drive low ({formatStorageBytes(storage.hostFreeBytes)} free)
                      </Trans>
                    )
                  ) : (
                    <Trans>Host drive is running low on space</Trans>
                  )
                ) : (
                  <Trans>Computer is {percent}% full</Trans>
                )}
              </div>
              {barShare !== null ? (
                <div
                  aria-hidden
                  className="h-1.5 w-full overflow-hidden rounded-full bg-warning/15"
                >
                  <div
                    className={`h-full rounded-full ${barShare >= 95 ? "bg-destructive" : "bg-warning"}`}
                    style={{ width: `${Math.max(4, Math.min(100, barShare))}%` }}
                  />
                </div>
              ) : null}
              {botNearLimit && storage && storage.usedBytes !== null ? (
                <div className="space-y-0.5 text-caption text-muted-foreground tabular-nums">
                  <p>
                    <Trans>
                      {formatStorageBytes(Math.max(0, storage.limitBytes - storage.usedBytes))} left
                      in {props.bot.name}&apos;s allowance
                    </Trans>
                  </p>
                  {storage.hostFreeBytes !== null && storage.hostTotalBytes !== null ? (
                    <p>
                      <Trans>
                        {formatStorageBytes(storage.hostFreeBytes)} free of{" "}
                        {formatStorageBytes(storage.hostTotalBytes)} on host drive
                      </Trans>
                    </p>
                  ) : null}
                </div>
              ) : hostLow && storage && storage.usedBytes !== null ? (
                <p className="text-caption text-muted-foreground tabular-nums">
                  <Trans>
                    This bot uses {formatStorageBytes(storage.usedBytes)} of{" "}
                    {formatStorageBytes(storage.limitBytes)}.
                  </Trans>
                </p>
              ) : null}
              <p className="text-caption text-muted-foreground">
                {botNearLimit ? (
                  <Trans>
                    Workspaces hold browser profiles, downloads, and packages. Clean up asks{" "}
                    {props.bot.name} in chat to delete old build files and caches, or give this bot
                    more space.
                  </Trans>
                ) : hostLow ? (
                  <Trans>
                    This measures the server drive hosting your computers. Clean up asks{" "}
                    {props.bot.name} in chat to remove unneeded caches, or free space on the host
                    drive.
                  </Trans>
                ) : (
                  <Trans>
                    Clean up sends a message asking {props.bot.name} to delete old build output and
                    caches.
                  </Trans>
                )}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Dismiss`}
              onClick={onDismissDiskWarning}
            >
              <X size={15} aria-hidden />
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {onExpandDisk && !(hostLow && !botNearLimit) ? (
              <Button variant="secondary" size="sm" onClick={onExpandDisk}>
                <Trans>Give bot more space</Trans>
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              disabled={cleaningUpDisk}
              title={t`Ask ${props.bot.name} in chat to remove old build output and caches`}
              onClick={onCleanUpDisk}
            >
              {cleaningUpDisk ? <Trans>Sending…</Trans> : <Trans>Clean up</Trans>}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function ComputerPreview({
  bot,
  computer,
  computerOpen,
  shownAbove,
  embeddedScreenUrl,
  screenConnecting = false,
  onScreenFrameLoad,
  screenFrameKey,
  heldScreen,
  screenFrameRef,
  computerScreenError,
  computerBooting,
  booting,
  showingRecoveryHint,
  showComputerRecoveryHint,
  sandboxProvider,
  onRecovered,
  onRecoveryDismissed,
  onOpenComputerSettings,
  onWake,
  onOpen,
  onTakeControl,
  onRelease,
  hasControl,
  takingControl,
  onComputerRestarted,
}: Omit<
  ComputerPanelProps,
  | "cleaningUpBackup"
  | "onCleanUpBackup"
  | "cleaningUpDisk"
  | "onCleanUpDisk"
  | "onDismissDiskWarning"
  | "onExpandDisk"
  | "onDismissRestartNotice"
>) {
  const showRestartMenu =
    Boolean(onComputerRestarted) &&
    !computerScreenError &&
    computer?.state === "running" &&
    !computerOpen;
  // A clickable preview invites a boot that costs money, so an idle computer only wakes from its button.
  const idle =
    !computerOpen &&
    !booting &&
    !computerBooting &&
    !computerScreenError &&
    !showComputerRecoveryHint &&
    !runsOnUserMachine(computer) &&
    (!computer || computer.state === "stopped" || computer.state === "suspended");
  const canOpen = !computerScreenError && !showingRecoveryHint;
  const showingScreen = Boolean(
    !idle &&
      !computerOpen &&
      !shownAbove &&
      !runsOnUserMachine(computer) &&
      computer?.state === "running" &&
      embeddedScreenUrl &&
      !computerScreenError,
  );
  const { fps, ref: trackedFrameRef } = useScreenFps({
    active: showingScreen,
    screenUrl: embeddedScreenUrl,
    externalRef: screenFrameRef,
  });
  const previewRef = useRef<HTMLDivElement | null>(null);
  const wasIdleRef = useRef(idle);
  useEffect(() => {
    if (wasIdleRef.current && !idle) {
      fadeIn(previewRef.current, 220);
    }
    wasIdleRef.current = idle;
  }, [idle]);

  if (idle) {
    return (
      <div
        data-testid="computer-preview"
        data-state="idle"
        className="relative flex aspect-[16/10] flex-col items-center justify-center gap-3 rounded-xl bg-muted/50 px-6"
      >
        <span aria-hidden className="relative">
          <BotAvatar
            avatarSet={bot.avatarSet}
            color={bot.color}
            identity={bot.id}
            size={44}
            className="opacity-50 grayscale"
          />
          <span className="absolute -end-3 -top-2 text-caption font-medium leading-none text-muted-foreground/70">
            z<sup>z</sup>
          </span>
        </span>
        <span className="text-body text-muted-foreground">
          <Trans>Asleep</Trans>
        </span>
        <Button
          variant="secondary"
          size="sm"
          data-testid="computer-preview-wake"
          className="transition-transform active:scale-[0.97]"
          onClick={onWake}
        >
          <Trans>Wake</Trans>
        </Button>
        {onComputerRestarted && computer?.canErase ? (
          <div className="absolute end-2 top-2 z-10">
            <ComputerRestartButton
              botId={bot.id}
              computer={computer}
              onChanged={onComputerRestarted}
              variant="menu"
              allowRestart={false}
              className="bg-background/90 text-muted-foreground shadow-md ring-1 ring-foreground/10 hover:bg-background"
            />
          </div>
        ) : null}
      </div>
    );
  }
  const controlling = Boolean(hasControl && showingScreen);
  const taking = Boolean(takingControl && showingScreen && !controlling);
  // Always allow grabbing control straight from the preview; backend takeover safely pauses any active run.
  const canControlOnClick = Boolean(onTakeControl && showingScreen && !controlling && !taking);
  const showFooter = Boolean(
    canOpen || (showingScreen && (controlling || taking || onTakeControl || fps !== null)),
  );
  const showBootingState = Boolean(computerBooting || booting || computer?.state === "booting");
  // Errors can grow past the preview ratio so their stacked recovery actions stay visible.
  const previewSizing = computerScreenError
    ? "py-6"
    : showingRecoveryHint
      ? ""
      : "aspect-[16/10] overflow-hidden";
  return (
    <div>
      <div className="relative rounded-xl">
        <div
          ref={previewRef}
          data-testid="computer-preview"
          data-screen-preview=""
          data-state={
            computer?.state === "running" && !runsOnUserMachine(computer) ? "running" : undefined
          }
          className={`group relative rounded-xl bg-muted/50 ${previewSizing}`}
        >
          {computerOpen ? (
            <div className="grid h-full place-items-center text-body text-muted-foreground/80">
              <Trans>Open in full window</Trans>
            </div>
          ) : shownAbove ? (
            // A second frame of one screen would spend a sign-in link that only works once.
            <div className="grid h-full place-items-center text-body text-muted-foreground/80">
              <Trans>Shown above chat</Trans>
            </div>
          ) : runsOnUserMachine(computer) ? (
            <DesktopKindEmptyState className="grid h-full place-items-center px-6 text-center text-body text-muted-foreground/80" />
          ) : computer?.state === "running" && embeddedScreenUrl && !computerScreenError ? (
            <>
              {screenFrames(screenFrameKey, embeddedScreenUrl, heldScreen).map((frame) => (
                <iframe
                  key={frame.key}
                  title={frame.held ? undefined : t`Bot screen preview`}
                  aria-hidden={frame.held || undefined}
                  tabIndex={-1}
                  ref={frame.held ? undefined : trackedFrameRef}
                  src={frame.url}
                  sandbox={screenIframeSandbox(frame.url)}
                  onLoad={frame.held ? undefined : onScreenFrameLoad}
                  className={`h-full w-full border-0 bg-black ${frame.held ? "absolute inset-0 z-[2]" : "relative z-[1]"}`}
                  allow="clipboard-read; clipboard-write"
                  style={{ pointerEvents: !frame.held && controlling ? "auto" : "none" }}
                />
              ))}
              {screenConnecting ? (
                <div
                  data-testid="computer-preview-connecting"
                  className="pointer-events-none absolute inset-0 z-[3] grid place-items-center bg-muted/90 px-6 backdrop-blur-[2px]"
                >
                  <ComputerWakeState phase="connecting" bot={bot} />
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid h-full place-items-center px-6 text-center text-body text-muted-foreground/80">
              {computerScreenError ??
                (showComputerRecoveryHint ? (
                  <ComputersUnavailableHint
                    sandboxProvider={sandboxProvider}
                    onRecovered={onRecovered}
                    onRecoveryDismissed={onRecoveryDismissed}
                    onOpenComputerSettings={onOpenComputerSettings}
                  />
                ) : showBootingState ? (
                  (computerBooting ?? <ComputerWakeState phase="booting" bot={bot} />)
                ) : computer?.state === "running" ? (
                  <ComputerWakeState phase="connecting" bot={bot} />
                ) : (
                  computerPreviewPlaceholder(computer?.state, booting)
                ))}
            </div>
          )}
          {canControlOnClick ? (
            <button
              type="button"
              data-testid="computer-preview-control"
              aria-label="Take control of computer"
              title="Click to take control"
              onClick={onTakeControl}
              className="absolute inset-0 z-[5] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="sr-only">Click to take control</span>
            </button>
          ) : null}
        </div>
        {controlling ? (
          <div
            aria-hidden="true"
            data-testid="computer-preview-control-ring"
            className="pointer-events-none absolute -inset-[2px] rounded-[14px] ring-2 ring-emerald-400/80"
          />
        ) : null}
        {showRestartMenu && onComputerRestarted ? (
          <div className="absolute end-2 top-2 z-10">
            <ComputerRestartButton
              botId={bot.id}
              computer={computer}
              onChanged={onComputerRestarted}
              variant="menu"
              className="bg-background/90 text-muted-foreground shadow-md ring-1 ring-foreground/10 hover:bg-background"
            />
          </div>
        ) : null}
      </div>
      {showFooter ? (
        <div
          data-testid="computer-preview-bar"
          className="mt-2 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex min-w-0 items-center gap-2">
            {controlling ? (
              <span
                data-testid="computer-preview-control-tag"
                className="inline-flex items-center gap-1.5 text-caption font-medium text-foreground"
              >
                <span
                  aria-hidden="true"
                  className="size-[7px] rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]"
                />
                You&apos;re in control
              </span>
            ) : taking ? (
              <span className="inline-flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
                <Loader2
                  size={12}
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
                <Trans>Taking control…</Trans>
              </span>
            ) : null}
            {showingScreen ? <ScreenFpsBadge fps={fps} /> : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {showingScreen && controlling && onRelease ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="computer-preview-release-button"
                onClick={onRelease}
              >
                <Trans>Release control</Trans>
              </Button>
            ) : showingScreen && !controlling && onTakeControl ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="computer-preview-take-control-button"
                disabled={taking}
                onClick={onTakeControl}
              >
                {taking ? (
                  <>
                    <Loader2
                      size={12}
                      className="animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                    <Trans>Taking control…</Trans>
                  </>
                ) : (
                  <Trans>Take control</Trans>
                )}
              </Button>
            ) : null}
            {canOpen ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                data-testid="computer-preview-open"
                aria-label="Full screen"
                title="Full screen"
                onClick={onOpen}
              >
                <Maximize2 strokeWidth={1.9} aria-hidden />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
