import type { Bot, Me } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { ComponentProps } from "react";
import { Suspense } from "react";
import { BondBotUpdatedPrompt } from "../../components/bondbot-update/BondBotUpdatedPrompt";
import { LazyIncomingCall } from "../../components/call/LazyIncomingCall";
import { useComputerUpdateWatch } from "../../components/computers/use-computer-update-watch";
import { PageViewHost } from "../../components/pages/PageViewHost";
import { shrinkScreen } from "../../lib/motion/screen-motion";
import { desktopBridge } from "../../lib/platform/desktop";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import type { SpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import type { CreateBotDialogInput } from "./bots/create-bot-dialog";
import type { useThreadState } from "./chat/use-thread-state";
import type { useComposerActions } from "./composer/use-composer-actions";
import type { PendingVpnChoice } from "./computer-vpn-control";
import type { useComputerControls, useComputerState } from "./computers/use-computer";
import type { useComputerChat } from "./computers/use-computer-chat";
import type { useFleetShell } from "./fleet/FleetShellHost";
import type { Panel } from "./right-panel-state";
import type { ShellDialogs as ShellDialogsType } from "./shell-dialogs";
import type { SettingsSection } from "./shell-overlay-url";
import type {
  AppOverlays as AppOverlaysType,
  SettingsOverlays as SettingsOverlaysType,
} from "./shell-overlays";
import { isApplePlatform } from "./shell-shortcuts";
import type { BulkDialogState } from "./sidebar/bulk-bot-dialogs";
import type { BulkBotSelection } from "./sidebar/use-bulk-bot-selection";
import type { useSpaceRoster } from "./sidebar/use-space-roster";
import type { useBotCall } from "./use-bot-call";
import type { ComputerVpnController } from "./use-computer-vpn";
import type { useShellDialogs } from "./use-shell-dialogs";

function withSavedTimezone(prev: Me | null | undefined, me: Me, adopted?: boolean) {
  if (!prev) return me;
  return adopted && prev.timezone != null ? prev : { ...prev, timezone: me.timezone };
}

const TimezonePrompt = lazyComponent(() =>
  import("./timezone-prompt").then((m) => m.TimezonePrompt),
);

const HostComputerPrompt = lazyComponent(() =>
  import("./host-computer-prompt").then((m) => m.HostComputerPrompt),
);
const GlobalVpnSwitchPrompts = lazyComponent(() =>
  import("../../components/vpn/VpnSwitchPromptBanner").then((m) => m.GlobalVpnSwitchPrompts),
);
const TeamComputerVpnChoice = lazyComponent(() =>
  import("./computers/team-computer-vpn-choice").then((m) => m.TeamComputerVpnChoice),
);
const ShellDialogs = lazyComponent(() => import("./shell-dialogs").then((m) => m.ShellDialogs));
const AppOverlays = lazyComponent(() => import("./shell-overlays").then((m) => m.AppOverlays));
const SettingsOverlays = lazyComponent(() =>
  import("./shell-overlays").then((m) => m.SettingsOverlays),
);
const FleetOverlays = lazyComponent(() =>
  import("./fleet/FleetOverlays").then((m) => m.FleetOverlays),
);
const ExpandComputerStorageDialog = lazyComponent(() =>
  import("./computers/computer-storage-visuals").then((m) => m.ExpandComputerStorageDialog),
);
const ShellComputerOverlay = lazyComponent(() =>
  import("./computers/shell-computer-overlay").then((m) => m.ShellComputerOverlay),
);
const KeyboardShortcutsDialog = lazyComponent(() =>
  import("./keyboard-shortcuts-dialog").then((m) => m.KeyboardShortcutsDialog),
);
const BulkDialogsHost = lazyComponent(() =>
  import("./sidebar/bulk-bot-dialogs").then((m) => m.BulkDialogsHost),
);

type Roster = ReturnType<typeof useSpaceRoster>;

/**
 * Hosts the shell's lazy dialogs, settings overlays, Fleet modals, bulk actions,
 * keyboard shortcuts sheet, and full-screen computer overlay.
 */
export function ShellModalsHost({
  dialogs,
  rpc,
  queries,
  roster,
  composer,
  thread,
  active,
  activeGroupId,
  activeBotId,
  activeThreadId,
  alive,
  navigate,
  setPanel,
  closeMobileSidebar,
  createBot,
  openCreatedBot,
  openBot,
  vpn,
  teamVpnChoice,
  onCloseTeamVpnChoice,
  deleteRoutineDialogProps,
  openSettings,
  overlay,
  setOverlay,
  messagingSurfaceEnabled,
  settingsSpace,
  showSettings,
  renameSpace,
  removeSpace,
  leftSpace,
  user,
  refetchSession,
  peerConversation,
  setPeerConversation,
  peerBot,
  botNames,
  bulkDialog,
  setBulkDialog,
  bulk,
  pointAskActive,
  voiceTranscribe,
  voice,
  shortcutsOpen,
  setShortcutsOpen,
  composerModelPicker,
  computerState,
  computerControls,
  computerChatProps,
  inGroup,
  multiviewOpen,
  recordingSkill,
  teachBusy,
  composerRunning,
  stopTeaching,
  refreshActiveTeaching,
  userId,
  refreshThread,
  fleetShell,
}: {
  dialogs: ReturnType<typeof useShellDialogs>;
  rpc: RpcClient;
  queries: SpaceQueries;
  roster: Roster;
  composer: ReturnType<typeof useComposerActions>;
  thread: ReturnType<typeof useThreadState>;
  active: Bot | undefined;
  activeGroupId: string | undefined;
  activeBotId: string | undefined;
  activeThreadId: string | undefined;
  alive: React.RefObject<boolean>;
  navigate: (path: string, options?: { replace?: boolean }) => void;
  setPanel: (panel: Panel) => void;
  closeMobileSidebar: () => void;
  createBot: (
    inputs: CreateBotDialogInput[],
    client: RpcClient,
    onItemCreated?: (index: number) => void,
  ) => Promise<void>;
  openCreatedBot: (bot: Bot) => void;
  openBot: (botId: string) => void;
  vpn: ComputerVpnController;
  teamVpnChoice: PendingVpnChoice | null;
  onCloseTeamVpnChoice: () => void;
  deleteRoutineDialogProps: ComponentProps<typeof ShellDialogsType>["deleteRoutineDialogProps"];
  openSettings: (section: SettingsSection) => void;
  overlay: ComponentProps<typeof AppOverlaysType>["overlay"];
  setOverlay: ComponentProps<typeof AppOverlaysType>["setOverlay"];
  messagingSurfaceEnabled: boolean;
  settingsSpace: ComponentProps<typeof SettingsOverlaysType>["settingsSpace"];
  showSettings: boolean;
  renameSpace: ComponentProps<typeof SettingsOverlaysType>["renameSpace"];
  removeSpace: ComponentProps<typeof SettingsOverlaysType>["removeSpace"];
  leftSpace: ComponentProps<typeof SettingsOverlaysType>["leftSpace"];
  user: ComponentProps<typeof SettingsOverlaysType>["user"];
  refetchSession: ComponentProps<typeof SettingsOverlaysType>["refetchSession"];
  peerConversation: ComponentProps<typeof SettingsOverlaysType>["peerConversation"];
  setPeerConversation: ComponentProps<typeof SettingsOverlaysType>["setPeerConversation"];
  peerBot: ComponentProps<typeof SettingsOverlaysType>["peerBot"];
  botNames: Map<string, string>;
  bulkDialog: BulkDialogState;
  setBulkDialog: (dialog: BulkDialogState) => void;
  bulk: BulkBotSelection;
  pointAskActive: boolean;
  voiceTranscribe: boolean | undefined;
  voice: ReturnType<typeof useBotCall>["voice"];
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  composerModelPicker: boolean;
  computerState: ReturnType<typeof useComputerState>;
  computerControls: ReturnType<typeof useComputerControls>;
  /** Shows the open chat beside the full screen, where both fit. */
  computerChatProps: ReturnType<typeof useComputerChat>["overlayProps"];
  inGroup: boolean;
  multiviewOpen: boolean;
  recordingSkill: ComponentProps<typeof ShellComputerOverlay>["recordingSkill"];
  teachBusy: boolean;
  composerRunning: boolean;
  stopTeaching: () => Promise<void>;
  refreshActiveTeaching: () => Promise<void>;
  userId: string | undefined;
  refreshThread: (botId: string) => Promise<unknown>;
  fleetShell: ReturnType<typeof useFleetShell>;
}) {
  const { bots, spaces, bootstrapMe, setBootstrapMe, refreshBots } = roster;
  const { stopping, sendError, stopRun, discardThreadAttachments } = composer;
  const { computerOpen, setComputerOpen } = computerState;
  const { computerBot, openComputer } = computerControls;

  useComputerUpdateWatch(() => {
    if (active) void refreshThread(active.id);
  });

  const hasGlobalVpnSwitchPrompts = Boolean(
    vpn.overview?.supported && (vpn.overview.pendingPrompts?.length ?? 0) > 0,
  );
  const anyShellDialogOpen = Boolean(
    dialogs.deleteTarget ||
      dialogs.deleteGroupTarget ||
      dialogs.renameTarget ||
      dialogs.newSectionTarget ||
      dialogs.renameSectionTarget ||
      dialogs.deleteSectionTarget ||
      dialogs.commandPaletteOpen ||
      dialogs.createBotOpen ||
      dialogs.newSpaceOpen ||
      dialogs.clearTarget ||
      deleteRoutineDialogProps,
  );
  const hasAppOverlay =
    overlay !== null &&
    (overlay.kind === "integrations" ||
      overlay.kind === "skills" ||
      overlay.kind === "templates" ||
      overlay.kind === "import" ||
      overlay.kind === "mcp");
  const hasSettingsOverlay =
    (overlay?.kind === "settings" && showSettings) || Boolean(peerConversation);
  const hasFleetOverlay = fleetShell.missionOpen || fleetShell.logOpen;

  return (
    <>
      <BondBotUpdatedPrompt />
      {desktopBridge() && bootstrapMe !== undefined ? (
        <Suspense fallback={null}>
          <HostComputerPrompt initialMe={bootstrapMe ?? undefined} onMeUpdated={setBootstrapMe} />
        </Suspense>
      ) : null}
      {userId && bootstrapMe ? (
        <Suspense fallback={null}>
          <TimezonePrompt
            key={userId}
            userId={userId}
            timezone={bootstrapMe.timezone}
            onSaved={(me, adopted) =>
              setBootstrapMe((prev) => withSavedTimezone(prev, me, adopted))
            }
          />
        </Suspense>
      ) : null}
      <PageViewHost />
      {hasGlobalVpnSwitchPrompts ? (
        <Suspense fallback={null}>
          <GlobalVpnSwitchPrompts vpn={vpn} botNames={botNames} activeBotId={active?.id} />
        </Suspense>
      ) : null}
      {!pointAskActive && bootstrapMe?.phoneCallsEnabled && bots.some((bot) => bot.incomingCall) ? (
        <LazyIncomingCall
          bots={bots}
          ready={voice.ready}
          deviceVoice={voice.deviceVoice}
          transcribe={voiceTranscribe}
          onAnswered={(botId) => navigate(`/app/${botId}`)}
        />
      ) : null}
      {teamVpnChoice !== null ? (
        <Suspense fallback={null}>
          <TeamComputerVpnChoice vpn={vpn} choice={teamVpnChoice} onClose={onCloseTeamVpnChoice} />
        </Suspense>
      ) : null}
      {anyShellDialogOpen || hasAppOverlay ? (
        <Suspense fallback={null}>
          {anyShellDialogOpen ? (
            <ShellDialogs
              dialogs={dialogs}
              rpc={rpc}
              bots={bots}
              activeId={active?.id}
              activeGroupId={activeGroupId}
              alive={alive}
              navigate={navigate}
              setPanel={setPanel}
              refreshBots={refreshBots}
              closeMobileSidebar={closeMobileSidebar}
              createBot={createBot}
              me={bootstrapMe}
              spaces={spaces}
              vpn={vpn.overview?.supported ? vpn : undefined}
              discardChatAttachments={discardThreadAttachments}
              clearOpenThread={thread.clearOpenThread}
              deleteRoutineDialogProps={deleteRoutineDialogProps}
              messagingEnabled={messagingSurfaceEnabled}
              onShortcuts={() => setShortcutsOpen(true)}
              setOverlay={setOverlay}
              openSettings={openSettings}
            />
          ) : null}
          {hasAppOverlay ? (
            <AppOverlays
              overlay={overlay}
              setOverlay={setOverlay}
              activeBotId={activeBotId}
              activeBot={active}
              activeGroupId={inGroup ? activeGroupId : undefined}
              activeThreadId={activeThreadId}
              stdioEnabled={bootstrapMe?.mcpStdioEnabled === true}
              messagingEnabled={messagingSurfaceEnabled}
              onOpenBot={(bot) => {
                openCreatedBot(bot);
                void bestEffort("refresh bots after opening one", refreshBots());
              }}
            />
          ) : null}
        </Suspense>
      ) : null}

      {hasSettingsOverlay ? (
        <Suspense fallback={null}>
          <SettingsOverlays
            rpc={rpc}
            queries={queries}
            overlay={overlay}
            setOverlay={setOverlay}
            settingsSpace={settingsSpace}
            showSettings={showSettings}
            spaces={spaces}
            renameSpace={renameSpace}
            removeSpace={removeSpace}
            leftSpace={leftSpace}
            refreshSpaces={() => refreshBots()}
            alive={alive}
            user={user}
            refetchSession={refetchSession}
            bootstrapMe={bootstrapMe}
            setBootstrapMe={setBootstrapMe}
            messagingEnabled={messagingSurfaceEnabled}
            peerConversation={peerConversation}
            setPeerConversation={setPeerConversation}
            active={active}
            peerBot={peerBot}
            openNewSpace={(spaceId) => dialogs.setNewSpaceOpen({ spaceId })}
            vpn={vpn}
            botNames={botNames}
            onOpenBot={(bot) => {
              openCreatedBot(bot);
              void bestEffort("refresh bots after opening one", refreshBots());
            }}
          />
        </Suspense>
      ) : null}

      {hasFleetOverlay ? (
        <Suspense fallback={null}>
          <FleetOverlays fleetShell={fleetShell} bots={bots} rpc={rpc} />
        </Suspense>
      ) : null}

      <Suspense fallback={null}>
        {bulkDialog ? (
          <BulkDialogsHost
            dialog={bulkDialog}
            activeSpaceId={bootstrapMe?.spaceId}
            voiceTranscribe={voiceTranscribe}
            uploadLimits={bootstrapMe}
            rpc={rpc}
            onOpenBot={openBot}
            onClose={() => setBulkDialog(null)}
            onCompleted={async (options) => {
              await refreshBots(options?.includeArchived);
              if (options?.clearSelection !== false) bulk.clearSelection();
            }}
          />
        ) : null}

        {shortcutsOpen ? (
          <KeyboardShortcutsDialog
            open={shortcutsOpen}
            onOpenChange={setShortcutsOpen}
            host={{ desktop: Boolean(desktopBridge()), apple: isApplePlatform() }}
            dictation={Boolean(bootstrapMe?.phoneCallsEnabled)}
            modelPicker={composerModelPicker}
          />
        ) : null}

        {computerControls.expandStorageProps.open ? (
          <ExpandComputerStorageDialog {...computerControls.expandStorageProps} />
        ) : null}

        {computerOpen && computerBot ? (
          <ShellComputerOverlay
            key={computerBot.id}
            ownsChat={computerBot.id === active?.id || (inGroup && !multiviewOpen)}
            refreshBots={refreshBots}
            {...computerControls.screenProps}
            {...computerChatProps}
            screenBotId={computerState.screenBotId ?? null}
            bot={computerBot}
            computerViewport={computerState.computerViewport}
            recordingSkill={recordingSkill}
            teachBusy={teachBusy}
            hasControl={computerControls.hasControl}
            composerRunning={composerRunning}
            stopping={stopping}
            sendError={sendError}
            onStopTeaching={stopTeaching}
            onStopRun={() => void stopRun()}
            onRelease={computerControls.releaseComputer}
            onTakeControl={() => void openComputer(computerBot.id, true)}
            onStart={() => computerControls.wakeComputer(computerBot.id, false)}
            onRefreshTeaching={refreshActiveTeaching}
            onClose={() => shrinkScreen(() => setComputerOpen(false))}
          />
        ) : null}
      </Suspense>
    </>
  );
}
