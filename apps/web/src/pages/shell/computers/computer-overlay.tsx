import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Bot, ComputerReleaseReason, ComputerStatus, TaughtSkill } from "@rakazo/contracts";
import { computerPreviewPlaceholder } from "@rakazo/i18n/computer-preview";
import { computerLabel } from "@rakazo/i18n/computer-usage";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { Loader2, PanelLeft, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef } from "react";
import { ComputerRestartButton } from "../../../components/computers/ComputerRestartButton";
import { SaveScreenshotButton } from "../../../components/computers/SaveScreenshotButton";
import { ScreenFpsBadge, useScreenFps } from "../../../components/computers/ScreenFpsBadge";
import { IconTooltip } from "../../../components/IconTooltip";
import { ScreenBackdrop } from "../../../components/screen-backdrop/ScreenBackdrop";
import { TeachCaptureOverlay } from "../../../components/teach/TeachCaptureOverlay";
import { TeachComputerOverlayControl } from "../../../components/teach/TeachComputerOverlay";
import {
  TeachRecordingChrome,
  TeachStopButton,
} from "../../../components/teach/TeachRecordingChrome";
import { runsOnUserMachine } from "../../../lib/computers/computer-sandbox";
import { screenFrames, screenIframeSandbox } from "../../../lib/computers/computer-screen";
import { growScreen } from "../../../lib/motion/screen-motion";
import {
  DARWIN_WINDOW_CONTROLS_WIDTH_PX,
  desktopBridge,
  windowChromeKind,
} from "../../../lib/platform/desktop";
import { ComputerReleaseActions } from "./computer-release-actions";
import {
  ComputerWakeState,
  DesktopKindEmptyState,
  resolveOwnedComputerScreen,
} from "./computer-view";

type ComputerOverlayProps = {
  bot: Bot;
  computer: ComputerStatus | null;
  computerViewport: { height: number; offsetTop: number } | null;
  recordingSkill: TaughtSkill | null;
  teachBusy: boolean;
  hasControl: boolean;
  composerRunning: boolean;
  stopping: boolean;
  booting: boolean;
  takingControl?: boolean;
  screenConnecting?: boolean;
  onScreenFrameLoad?: () => void;
  sendError: string | null;
  embeddedScreenUrl: string | null;
  /** Bot that owns `embeddedScreenUrl`; mismatches stay hidden across bot switches. */
  screenBotId?: string | null;
  /** Changes to load the screen again in a new frame. */
  screenFrameKey?: string;
  heldScreen?: { url: string; key: string } | null;
  screenFrameRef: (frame: HTMLIFrameElement | null) => void;
  computerScreenError: ReactNode;
  computerBooting: ReactNode;
  onStopTeaching: () => void | Promise<void>;
  onStopRun: () => void;
  onRelease: (reason?: ComputerReleaseReason) => Promise<void>;
  onTakeControl: () => void;
  onStart: () => void;
  onRefreshTeaching: () => Promise<void>;
  onDismissRestartNotice?: () => void;
  onComputerRestarted?: () => Promise<void>;
  chatShown?: boolean;
  /** Left out while recording, and where the screen is too narrow for both. */
  onToggleChat?: () => void;
  onClose: () => void;
};

export function ComputerOverlay({
  bot,
  computer,
  computerViewport,
  recordingSkill,
  teachBusy,
  hasControl,
  composerRunning,
  stopping,
  booting,
  takingControl = false,
  screenConnecting = false,
  onScreenFrameLoad,
  sendError,
  embeddedScreenUrl,
  screenBotId,
  screenFrameKey,
  heldScreen,
  screenFrameRef,
  computerScreenError,
  computerBooting,
  onStopTeaching,
  onStopRun,
  onRelease,
  onTakeControl,
  onStart,
  onRefreshTeaching,
  onDismissRestartNotice,
  onComputerRestarted,
  chatShown = false,
  onToggleChat,
  onClose,
}: ComputerOverlayProps) {
  const owned = resolveOwnedComputerScreen(
    bot.id,
    computer,
    embeddedScreenUrl,
    screenBotId,
    heldScreen,
  );
  computer = owned.computer;
  embeddedScreenUrl = owned.embeddedScreenUrl;
  heldScreen = owned.heldScreen;
  // The picture is taken on the server from the running computer, so it does not wait for the frame
  // to connect; a user's own machine has no screen here to take.
  const canSaveScreenshot = !runsOnUserMachine(computer) && computer?.state === "running";
  const showingScreen = Boolean(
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
  const screen = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => growScreen(screen.current), []);
  const chatLabel = chatShown ? t`Hide chat` : t`Show chat`;
  return (
    <div ref={screen} data-screen-full="" className="fixed inset-0 z-30">
      <div data-screen-backdrop="" className="absolute inset-0 bg-background" />
      <div
        data-testid="computer-viewport"
        className={`fixed ${chatShown ? "start-80 lg:start-96" : "start-0"} end-0 top-0 flex flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]`}
        style={{
          height: computerViewport ? `${computerViewport.height}px` : "100dvh",
          top: computerViewport ? `${computerViewport.offsetTop}px` : undefined,
        }}
      >
        <div
          data-testid="computer-chrome"
          data-screen-bar=""
          className="app-no-drag flex items-center justify-between gap-2 border-b border-sidebar-border px-3 py-3.5 sm:gap-4 sm:px-[18px]"
          style={
            !chatShown && windowChromeKind(desktopBridge()) === "darwin"
              ? { paddingLeft: DARWIN_WINDOW_CONTROLS_WIDTH_PX + 18 }
              : undefined
          }
        >
          <div className="flex min-w-10 flex-1 items-center gap-3">
            {onToggleChat ? (
              <IconTooltip label={chatLabel}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground aria-pressed:bg-secondary aria-pressed:text-foreground"
                  aria-label={chatLabel}
                  aria-pressed={chatShown}
                  onClick={onToggleChat}
                >
                  <PanelLeft size={16} strokeWidth={1.8} />
                </Button>
              </IconTooltip>
            ) : null}
            <BotAvatar
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={28}
              status={bot.status}
            />
            {recordingSkill ? (
              <TeachRecordingChrome
                recording={recordingSkill}
                botId={bot.id}
                busy={teachBusy}
                onStop={onStopTeaching}
                variant="overlay"
              />
            ) : (
              <span
                className="truncate text-body-lg font-medium text-foreground max-sm:sr-only"
                dir="auto"
              >
                {computerLabel(computer?.mode, bot.name)}
              </span>
            )}
            {!recordingSkill && hasControl && computer?.state === "running" ? (
              <span
                data-testid="computer-overlay-control-status"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-caption font-semibold text-emerald-400 ring-1 ring-emerald-400/40"
              >
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]"
                />
                You&apos;re in control
              </span>
            ) : null}
            {!recordingSkill && hasControl && computer?.shared ? (
              <span
                data-testid="computer-shared-browser"
                className="min-w-0 truncate text-body-sm text-muted-foreground max-sm:sr-only"
              >
                <Trans>Sites you sign in to stay signed in for everyone in this space</Trans>
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1.5 sm:gap-3">
            {showingScreen ? <ScreenFpsBadge fps={fps} /> : null}
            {composerRunning ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t`Stop`}
                data-testid="computer-overlay-stop"
                onClick={() => void onStopRun()}
                disabled={stopping}
              >
                <Trans>Stop</Trans>
              </Button>
            ) : null}
            {recordingSkill ? (
              <TeachStopButton busy={teachBusy} onStop={onStopTeaching} />
            ) : hasControl ? (
              <ComputerReleaseActions
                takeoverRequested={Boolean(computer?.takeoverRequested)}
                onRelease={onRelease}
              />
            ) : computer?.state === "running" && computer.canControl !== false ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={booting || takingControl}
                onClick={() => void onTakeControl()}
              >
                {takingControl ? (
                  <>
                    <Loader2
                      size={14}
                      className="animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                    Taking control…
                  </>
                ) : (
                  <Trans>Take control</Trans>
                )}
              </Button>
            ) : null}
            {!recordingSkill && computer?.canControl !== false ? (
              <TeachComputerOverlayControl
                key={bot.id}
                botId={bot.id}
                computer={computer}
                busy={teachBusy}
                onRefresh={onRefreshTeaching}
              />
            ) : null}
            {canSaveScreenshot ? (
              <SaveScreenshotButton key={`screenshot-${bot.id}`} botId={bot.id} />
            ) : null}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
              {onComputerRestarted && !computerScreenError && computer?.state === "running" ? (
                <ComputerRestartButton
                  botId={bot.id}
                  computer={computer}
                  onChanged={onComputerRestarted}
                  variant="menu"
                />
              ) : null}
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                data-computer-close=""
                aria-label={t`Close computer`}
                onClick={() => onClose()}
              >
                <X size={16} strokeWidth={1.8} />
              </Button>
            </div>
          </div>
        </div>
        {sendError ? (
          <div
            role="alert"
            className="border-b border-destructive/40 bg-destructive/10 px-[18px] py-2 text-body-sm text-destructive"
          >
            {sendError}
          </div>
        ) : null}
        {computer?.lastRestartReason || computer?.lastRestartAt ? (
          <div
            data-testid="computer-overlay-restart-notice"
            className="flex items-center gap-2 border-b border-warning/40 bg-warning/10 px-[18px] py-2 text-body-sm"
          >
            <RotateCcw aria-hidden size={14} strokeWidth={1.9} className="shrink-0 text-warning" />
            <span className="min-w-0 flex-1 text-foreground">
              {computer.lastRestartAt ? (
                <Trans>
                  Restarted at{" "}
                  {new Date(computer.lastRestartAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Trans>
              ) : (
                <Trans>Computer restarted</Trans>
              )}
              {computer.lastRestartReason ? `: ${computer.lastRestartReason}` : ""}
            </span>
            {onDismissRestartNotice ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t`Dismiss`}
                onClick={onDismissRestartNotice}
              >
                <X size={14} aria-hidden />
              </Button>
            ) : null}
          </div>
        ) : null}
        <div
          data-screen-box=""
          data-testid={
            !recordingSkill && hasControl && showingScreen
              ? "computer-overlay-control-ring"
              : undefined
          }
          className={`relative min-h-0 flex-1 bg-background ${
            !recordingSkill && hasControl && showingScreen ? "border-2 border-emerald-400/80" : ""
          }`}
        >
          {runsOnUserMachine(computer) ? (
            <DesktopKindEmptyState className="grid h-full place-items-center px-8 text-center text-body text-muted-foreground/80" />
          ) : showingScreen && embeddedScreenUrl ? (
            <>
              <ScreenBackdrop botColor={bot.color} computer={computer} working={composerRunning} />
              {screenFrames(screenFrameKey, embeddedScreenUrl, heldScreen).map((frame) => (
                <iframe
                  key={frame.key}
                  title={frame.held ? undefined : t`Bot screen`}
                  aria-hidden={frame.held || undefined}
                  tabIndex={frame.held ? -1 : undefined}
                  ref={frame.held ? undefined : trackedFrameRef}
                  src={frame.url}
                  sandbox={screenIframeSandbox(frame.url)}
                  onLoad={frame.held ? undefined : onScreenFrameLoad}
                  className={`h-full w-full border-0 [color-scheme:normal] ${frame.held ? "absolute inset-0 z-[2] bg-black" : "relative z-[1] bg-transparent"}`}
                  allow="clipboard-read; clipboard-write; fullscreen"
                  style={{
                    pointerEvents: frame.held || recordingSkill || !hasControl ? "none" : "auto",
                  }}
                />
              ))}
              {screenConnecting ? (
                <div
                  data-testid="computer-overlay-connecting"
                  className="pointer-events-none absolute inset-0 z-[3] grid place-items-center bg-background/85 backdrop-blur-[2px]"
                >
                  <ComputerWakeState phase="connecting" bot={bot} />
                </div>
              ) : null}
              {bot ? (
                <TeachCaptureOverlay
                  botId={bot.id}
                  skill={recordingSkill}
                  enabled={Boolean(recordingSkill)}
                  screenWidth={computer?.screenWidth}
                  screenHeight={computer?.screenHeight}
                />
              ) : null}
            </>
          ) : (
            <div className="grid h-full place-items-center text-body text-muted-foreground/80">
              {computerScreenError ??
                computerBooting ??
                (computer?.state === "stopped" || computer?.state === "suspended" ? (
                  <div className="flex flex-col items-center gap-3">
                    <p>
                      {computer.state === "suspended"
                        ? t`Computer is asleep`
                        : t`Computer is stopped`}
                    </p>
                    <Button variant="outline" size="sm" onClick={onStart}>
                      <Trans>Start</Trans>
                    </Button>
                  </div>
                ) : computer?.state === "running" ? (
                  <ComputerWakeState phase="connecting" bot={bot} />
                ) : (
                  computerPreviewPlaceholder(computer?.state, false)
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
