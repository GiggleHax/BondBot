import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Bot, ComputerStatus } from "@rakazo/contracts";
import { computerPreviewPlaceholder } from "@rakazo/i18n/computer-preview";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { HardDrive, Loader2, Maximize2, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { ComputersUnavailableHint } from "../../../components/computers/ComputersUnavailableHint";
import { ScreenFpsBadge, useScreenFps } from "../../../components/computers/ScreenFpsBadge";
import { runsOnUserMachine } from "../../../lib/computers/computer-sandbox";
import { screenFrames, screenIframeSandbox } from "../../../lib/computers/computer-screen";
import { DesktopKindEmptyState, resolveOwnedComputerScreen } from "./computer-view";

type ComputerPanelProps = {
  bot: Bot;
  computer: ComputerStatus | null;
  computerOpen: boolean;
  /** The screen is docked above the chat, so the preview here stays empty. */
  shownAbove?: boolean;
  embeddedScreenUrl: string | null;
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
  cleaningUpDisk?: boolean;
  onCleanUpDisk?: () => void;
  onDismissDiskWarning?: () => void;
  onDismissRestartNotice?: () => void;
};

function formatRestartTime(iso?: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ComputerPanel({
  cleaningUpDisk,
  onCleanUpDisk,
  onDismissDiskWarning,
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
  const restartTime = formatRestartTime(owned.computer?.lastRestartAt);
  const restartReason = owned.computer?.lastRestartReason;
  const percent = owned.computer?.diskFullPercent;
  const warn = percent !== undefined && onCleanUpDisk && onDismissDiskWarning;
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
      {warn && (
        <div
          data-testid="computer-disk-warning"
          className="mt-2 flex items-center gap-2 rounded-[14px] border border-warning/40 py-1.5 ps-3 pe-1.5 text-body"
        >
          <HardDrive aria-hidden size={15} strokeWidth={1.9} className="shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            <Trans>Computer is {percent}% full</Trans>
          </span>
          <Button variant="secondary" size="sm" disabled={cleaningUpDisk} onClick={onCleanUpDisk}>
            <Trans>Clean up</Trans>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Dismiss`}
            onClick={onDismissDiskWarning}
          >
            <X size={15} aria-hidden />
          </Button>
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
}: Omit<ComputerPanelProps, "cleaningUpDisk" | "onCleanUpDisk" | "onDismissDiskWarning">) {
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
  if (idle) {
    return (
      <div
        data-testid="computer-preview"
        data-state="idle"
        className="flex aspect-[16/10] flex-col items-center justify-center gap-3 rounded-xl bg-muted/50 px-6"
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
        <Button variant="secondary" size="sm" data-testid="computer-preview-wake" onClick={onWake}>
          <Trans>Wake</Trans>
        </Button>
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
  return (
    <div>
      <div className="relative rounded-xl">
        <div
          data-testid="computer-preview"
          data-screen-preview=""
          data-state={
            computer?.state === "running" && !runsOnUserMachine(computer) ? "running" : undefined
          }
          className={`group relative rounded-xl bg-muted/50 ${
            showingRecoveryHint ? "" : "aspect-[16/10] overflow-hidden"
          }`}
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
            screenFrames(screenFrameKey, embeddedScreenUrl, heldScreen).map((frame) => (
              <iframe
                key={frame.key}
                title={frame.held ? undefined : t`Bot screen preview`}
                aria-hidden={frame.held || undefined}
                tabIndex={-1}
                ref={frame.held ? undefined : trackedFrameRef}
                src={frame.url}
                sandbox={screenIframeSandbox(frame.url)}
                className={`h-full w-full border-0 bg-black ${frame.held ? "absolute inset-0 z-[2]" : "relative z-[1]"}`}
                allow="clipboard-read; clipboard-write"
                style={{ pointerEvents: !frame.held && controlling ? "auto" : "none" }}
              />
            ))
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
                ) : (
                  (computerBooting ?? computerPreviewPlaceholder(computer?.state, booting))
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
