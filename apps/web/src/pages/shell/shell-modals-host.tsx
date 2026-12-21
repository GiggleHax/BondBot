import type { Bot } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { ComponentProps } from "react";
import { Suspense } from "react";
import { BondBotUpdatedPrompt } from "../../components/bondbot-update/BondBotUpdatedPrompt";
import { LazyIncomingCall } from "../../components/call/LazyIncomingCall";
import { useComputerUpdateWatch } from "../../components/computers/use-computer-update-watch";
import { PageViewHost } from "../../components/pages/PageViewHost";
import { GlobalVpnSwitchPrompts } from "../../components/vpn/VpnSwitchPromptBanner";
import { shrinkScreen } from "../../lib/motion/screen-motion";
import { desktopBridge } from "../../lib/platform/desktop";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import type { SpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import type { CreateBotDialogInput } from "./bots/create-bot-dialog";
import type { useThreadState } from "./chat/use-thread-state";
import type { useComposerActions } from "./composer/use-composer-actions";
import type { PendingVpnChoice } from "./computer-vpn-control";
import { TeamComputerVpnChoice } from "./computers/team-computer-vpn-choice";
import type { useComputerControls, useComputerState } from "./computers/use-computer";
import type { useFleetShell } from "./fleet/FleetShellHost";
import { FleetOverlays } from "./fleet/FleetShellHost";
import { HostComputerPrompt } from "./host-computer-prompt";
import type { Panel } from "./right-panel-state";
import type { useShellDialogs } from "./shell-dialogs";
import { ShellDialogs } from "./shell-dialogs";
import type {
  AppOverlays as AppOverlaysType,
  SettingsOverlays as SettingsOverlaysType,
} from "./shell-overlays";
import { AppOverlays, SettingsOverlays } from "./shell-overlays";
import { isApplePlatform } from "./shell-shortcuts";
import type { BulkDialogState } from "./sidebar/bulk-bot-dialogs";
import type { BulkBotSelection } from "./sidebar/use-bulk-bot-selection";
import type { useSpaceRoster } from "./sidebar/use-space-roster";
import { TimezonePrompt, withSavedTimezone } from "./timezone-prompt";
import type { useBotCall } from "./use-bot-call";
import type { ComputerVpnController } from "./use-computer-vpn";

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
  paletteActions,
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
  deleteRoutineDialogProps: ComponentProps<typeof ShellDialogs>["deleteRoutineDialogProps"];
  paletteActions: ComponentProps<typeof ShellDialogs>["paletteActions"];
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

  return (
    <>
      <BondBotUpdatedPrompt />
      {bootstrapMe !== undefined ? (
        <HostComputerPrompt initialMe={bootstrapMe ?? undefined} onMeUpdated={setBootstrapMe} />
      ) : null}
      {userId && bootstrapMe ? (
        <TimezonePrompt
          key={userId}
          userId={userId}
          timezone={bootstrapMe.timezone}
          onSaved={(me, adopted) => setBootstrapMe((prev) => withSavedTimezone(prev, me, adopted))}
        />
      ) : null}
      <PageViewHost />
      <GlobalVpnSwitchPrompts vpn={vpn} botNames={botNames} activeBotId={active?.id} />
      {!pointAskActive && bootstrapMe?.phoneCallsEnabled && bots.some((bot) => bot.incomingCall) ? (
        <LazyIncomingCall
          bots={bots}
          ready={voice.ready}
          deviceVoice={voice.deviceVoice}
          transcribe={voiceTranscribe}
          onAnswered={(botId) => navigate(`/app/${botId}`)}
        />
      ) : null}
      <TeamComputerVpnChoice vpn={vpn} choice={teamVpnChoice} onClose={onCloseTeamVpnChoice} />
      <Suspense fallback={null}>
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
          paletteActions={paletteActions}
        />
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
      </Suspense>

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

      <FleetOverlays fleetShell={fleetShell} bots={bots} rpc={rpc} />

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
