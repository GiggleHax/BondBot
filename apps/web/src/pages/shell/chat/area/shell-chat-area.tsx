import { Trans } from "@lingui/react/macro";
import { Button, toast } from "@rakazo/ui-web";
import { Plus } from "lucide-react";
import type { ComponentProps, PointerEvent } from "react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { LazyCallReturnBar } from "../../../../components/call/LazyCallCard";
import { toolActivityPreference } from "../../../../lib/chat/tool-activity-preference";
import { composerEnterToSendPreference } from "../../../../lib/composer/composer-enter-to-send-pref";
import { lazyComponent } from "../../../../lib/platform/preload-recovery";
import { bondbotFeatures } from "../../../../lib/preferences/bondbot-features";
import type { useChatPreferences } from "../../../../lib/preferences/chat-preferences";
import { multiviewOpenPreference } from "../../../../lib/preferences/multiview-pref";
import type { spaceQueries } from "../../../../lib/query/query";
import type { createSpaceRpc, selectedSpaceId } from "../../../../lib/query/rpc";
import { errorText } from "../../../../lib/query/user-error";
import { screenDockPreference } from "../../../../lib/screen-dock";
import { ChatComposerArea } from "../../composer/chat-composer-area";
import type { useComposerActions } from "../../composer/use-composer-actions";
import type { useComposerModelShortcuts } from "../../composer/use-composer-model-shortcuts";
import type { useComputerState } from "../../computers/use-computer";
import type { useComputerControls } from "../../computers/use-computer-controls";
import type { MultiviewWorkspace as MultiviewWorkspaceType } from "../../multiview/MultiviewWorkspace";
import type { MultiviewTiles } from "../../multiview/use-multiview-tiles";
import type { useShellDialogs } from "../../shell-dialogs";
import type { useMobileSidebar } from "../../sidebar/use-mobile-sidebar";
import type { useSpaceRoster } from "../../sidebar/use-space-roster";
import type { useActiveChat } from "../../use-active-chat";
import type { useBotCall } from "../../use-bot-call";
import type { ComputerVpnController } from "../../use-computer-vpn";
import type { useShellSettings } from "../../use-shell-settings";
import { ChatColumn } from "../chat-column";
import { ChatHeader } from "../chat-header";
import type { Transcript } from "../live-transcript";
import { LiveTranscript } from "../live-transcript";
import type { useChatRead } from "../use-chat-read";
import type { useMessageActions } from "../use-message-actions";
import type { useMessageJump } from "../use-message-jump";
import type { useThreadState } from "../use-thread-state";
import type { useThreadSync } from "../use-thread-sync";
import type { useTranscriptView } from "../use-transcript-view";
import { ChatSwitchFade } from "./chat-switch-fade";

const MultiviewWorkspace = lazy(() =>
  import("../../multiview/MultiviewWorkspace").then((module) => ({
    default: module.MultiviewWorkspace,
  })),
);
const DockedScreen = lazyComponent(() =>
  import("../../DockedScreen").then((module) => module.DockedScreen),
);

type Roster = ReturnType<typeof useSpaceRoster>;
type View = ReturnType<typeof useTranscriptView>;
type Jump = ReturnType<typeof useMessageJump>;
type Sync = ReturnType<typeof useThreadSync>;
type Actions = ReturnType<typeof useMessageActions>;
type Composer = ComponentProps<typeof ChatComposerArea>;
type TranscriptProps = ComponentProps<typeof Transcript>;
type Multiview = ComponentProps<typeof MultiviewWorkspaceType>;

/** The middle of the shell: the open chat, or Multiview in its place. */
export function ShellChatArea({
  rpc,
  queries,
  userId,
  shellSpaceId,
  chatPreferences,
  multiview,
  userBubble,
  botBubble,
  chatBackground,
  active,
  activeGroup,
  inGroup,
  groupId,
  view,
  composer,
  vpn,
  computerState,
  computerControls,
  thread,
  scrollRequest,
  clearScrollRequest,
  jumpToReplyMessage,
  read,
  paging,
  startSideChat,
  sideChats,
  refreshActiveThread,
  replyToMessage,
  quoteMessage,
  markMessageUnread,
  registerQuoteShortcut,
  openBot,
  openPeerMessages,
  addSkillRoutine,
  speakingMessageId,
  speakMessage,
  callHoldsSpeaker,
  openImportSetup,
  openApprovalSettings,
  openAgentImport,
  recordingSkill,
  composerMentionTargets,
  agentSkills,
  refreshAgentSkills,
  onMentionOpen,
  modelShortcuts,
  openSettings,
  openChatSettings,
  setPanel,
  setModelFocusRequest,
  dialogs,
  isMobileSidebar,
  mobileSidebarOpen,
  setMobileSidebarOpen,
  panelCoversChat,
  besideComputer,
  coveredByComputer,
  chatPanelOpen,
  toggleChatPanel,
  findOpen,
  setFindOpen,
  findInputRef,
  focusComposer,
  onCallBack,
  voiceCall,
  voiceReady,
  phoneCallsEnabled,
  dictationTranscribe,
  toggleMultiview,
  screenDockActive,
  showNewBotPrompt,
  roster,
  onEmptyAreaPointerDown,
  onResumeBot,
  selectMessagesRequest,
  onSelectMessagesHandled,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  queries: ReturnType<typeof spaceQueries>;
  userId: Multiview["meId"];
  shellSpaceId: ReturnType<typeof selectedSpaceId>;
  chatPreferences: ReturnType<typeof useChatPreferences>;
  userBubble: ReturnType<typeof useActiveChat>["userBubble"];
  botBubble: ReturnType<typeof useActiveChat>["botBubble"];
  chatBackground: ReturnType<typeof useActiveChat>["chatBackground"];
  active: ReturnType<typeof useActiveChat>["active"];
  activeGroup: ReturnType<typeof useActiveChat>["activeGroup"];
  inGroup: boolean;
  groupId: string | undefined;
  view: View;
  composer: ReturnType<typeof useComposerActions>;
  vpn: ComputerVpnController;
  computerState: ReturnType<typeof useComputerState>;
  computerControls: ReturnType<typeof useComputerControls>;
  thread: ReturnType<typeof useThreadState>;
  scrollRequest: Jump["scrollRequest"];
  clearScrollRequest: Jump["clearScrollRequest"];
  jumpToReplyMessage: Jump["jumpToReplyMessage"];
  read: ReturnType<typeof useChatRead>;
  paging: Sync["paging"];
  startSideChat?: Composer["startSideChat"];
  sideChats?: TranscriptProps["sideChats"];
  refreshActiveThread: Sync["refreshActiveThread"];
  replyToMessage: Actions["replyToMessage"];
  quoteMessage: Actions["quoteMessage"];
  markMessageUnread: Actions["markMessageUnread"];
  registerQuoteShortcut: TranscriptProps["onQuoteShortcutChange"];
  openBot: (id: string) => void;
  openPeerMessages: TranscriptProps["onOpenPeerMessages"];
  addSkillRoutine: TranscriptProps["onAddRoutine"];
  speakingMessageId: TranscriptProps["speakingMessageId"];
  speakMessage: TranscriptProps["onSpeak"];
  callHoldsSpeaker: TranscriptProps["callHoldsSpeaker"];
  openImportSetup: TranscriptProps["onOpenImportSetup"];
  openApprovalSettings: TranscriptProps["onOpenApprovalSettings"];
  openAgentImport: TranscriptProps["onOpenAgentImport"];
  recordingSkill: unknown;
  composerMentionTargets: Composer["mentionTargets"];
  agentSkills: Composer["agentSkills"];
  refreshAgentSkills: Composer["onSlashOpen"];
  modelShortcuts: ReturnType<typeof useComposerModelShortcuts>;
  openSettings: ReturnType<typeof useShellSettings>["openSettings"];
  openChatSettings: Composer["openChatSettings"];
  setPanel: Composer["setPanel"];
  setModelFocusRequest: Composer["setModelFocusRequest"];
  dialogs: ReturnType<typeof useShellDialogs>;
  isMobileSidebar: boolean;
  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: ReturnType<typeof useMobileSidebar>["setMobileSidebarOpen"];
  panelCoversChat: boolean;
  chatPanelOpen: boolean;
  toggleChatPanel: () => void;
  findOpen: boolean;
  setFindOpen: (open: boolean) => void;
  findInputRef: ComponentProps<typeof ChatColumn>["findInputRef"];
  focusComposer: () => void;
  onCallBack: ReturnType<typeof useBotCall>["onCallBack"];
  voiceCall: ReturnType<typeof useBotCall>["voiceCall"];
  voiceReady: boolean;
  phoneCallsEnabled: boolean;
  dictationTranscribe: boolean;
  toggleMultiview: () => void;
  onMentionOpen: Composer["onMentionOpen"];
  /** The chat shows beside its bot's full screen. */
  besideComputer: boolean;
  /** The full screen is over the chat. */
  coveredByComputer: boolean;
  multiview: MultiviewTiles;
  screenDockActive: boolean;
  showNewBotPrompt: boolean;
  roster: Roster;
  onEmptyAreaPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onResumeBot?: (bot: NonNullable<ReturnType<typeof useActiveChat>["active"]>) => void;
  selectMessagesRequest?: { botId: string; nonce: number } | null;
  onSelectMessagesHandled?: () => void;
}) {
  const { bootstrapMe, bots, botsRef, archivedBots, setBots, refreshBots } = roster;
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set());
  const [deletingMessages, setDeletingMessages] = useState(false);
  const lastSelectedIdRef = useRef<string | null>(null);
  const handledSelectNonceRef = useRef<number | null>(null);
  const chatIdentity = inGroup ? `g:${groupId ?? ""}` : `b:${active?.id ?? ""}`;
  useEffect(() => {
    setSelectMode(false);
    setSelectedMessageIds(new Set());
    lastSelectedIdRef.current = null;
  }, [chatIdentity]);
  useEffect(() => {
    if (
      !inGroup &&
      selectMessagesRequest &&
      active?.id === selectMessagesRequest.botId &&
      handledSelectNonceRef.current !== selectMessagesRequest.nonce
    ) {
      handledSelectNonceRef.current = selectMessagesRequest.nonce;
      setSelectMode(true);
      setSelectedMessageIds(new Set());
      lastSelectedIdRef.current = null;
      onSelectMessagesHandled?.();
    }
  }, [selectMessagesRequest, active?.id, inGroup, onSelectMessagesHandled]);
  const deleteTarget = inGroup && groupId ? { groupId } : active ? { botId: active.id } : null;
  const runDeleteMessages = useCallback(
    async (input: { messageIds?: string[]; fromMessageId?: string }) => {
      if (!deleteTarget) return;
      setDeletingMessages(true);
      try {
        const res = await rpc.threads.deleteMessages({ ...deleteTarget, ...input });
        setSelectMode(false);
        setSelectedMessageIds(new Set());
        lastSelectedIdRef.current = null;
        await refreshActiveThread();
        void refreshBots();
        toast.success(
          res.deletedCount === 1 ? "Deleted 1 message" : `Deleted ${res.deletedCount} messages`,
        );
      } catch (error) {
        toast.error(errorText(error, "Could not delete messages"));
      } finally {
        setDeletingMessages(false);
      }
    },
    [deleteTarget, rpc, refreshActiveThread, refreshBots],
  );
  const handleToggleSelectMessage = useCallback(
    (messageId: string, shiftKey: boolean, visibleOrder: string[]) => {
      setSelectedMessageIds((current) => {
        const next = new Set(current);
        if (shiftKey && lastSelectedIdRef.current) {
          const from = visibleOrder.indexOf(lastSelectedIdRef.current);
          const to = visibleOrder.indexOf(messageId);
          if (from !== -1 && to !== -1) {
            const [start, end] = from < to ? [from, to] : [to, from];
            for (let i = start; i <= end; i += 1) {
              const id = visibleOrder[i];
              if (id) next.add(id);
            }
            lastSelectedIdRef.current = messageId;
            return next;
          }
        }
        if (next.has(messageId)) next.delete(messageId);
        else next.add(messageId);
        lastSelectedIdRef.current = messageId;
        return next;
      });
    },
    [],
  );
  const { computerBot, openComputer } = computerControls;
  const { computerOpen } = computerState;
  const { activeSnapshot, composerRunning } = view;
  const pointAskActive = Boolean(composer.pointAsk);
  const multiviewEnabled = bondbotFeatures.multiview.use();
  const dockedScreenEnabled = bondbotFeatures.dockedScreen.use();
  const multiviewOpen = !pointAskActive && multiviewEnabled && multiviewOpenPreference.use();
  const effectiveScreenDockActive = !pointAskActive && screenDockActive;
  const screenDockOn = screenDockPreference.use();
  const showToolActivity = toolActivityPreference.use();
  const enterToSend = composerEnterToSendPreference.use();
  return (
    <>
      {multiviewOpen ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <LazyCallReturnBar />
          <Suspense fallback={null}>
            <MultiviewWorkspace
              spaceId={bootstrapMe?.spaceId ?? shellSpaceId ?? "default"}
              isMobile={isMobileSidebar}
              drawerOpen={mobileSidebarOpen}
              covered={panelCoversChat}
              bots={bots}
              botsRef={botsRef}
              archivedBots={archivedBots}
              activeBotId={active?.id}
              rpc={rpc}
              queries={queries}
              meId={userId}
              streamReplies={chatPreferences.streamReplies}
              showToolActivity={showToolActivity}
              sandboxProvider={bootstrapMe?.sandboxProvider}
              vpn={vpn}
              maximizedBotId={computerOpen ? (computerBot?.id ?? null) : null}
              onOpenNavigation={() => setMobileSidebarOpen(true)}
              onMaximize={(targetBotId) => void openComputer(targetBotId)}
              onOpenFullChat={openBot}
              onOpenBot={openBot}
              onCreateBot={() => dialogs.setCreateBotOpen(true)}
              onExit={() => multiviewOpenPreference.set(false)}
              refreshBots={refreshBots}
              onBotUpdated={(updated) =>
                setBots((current) => current.map((bot) => (bot.id === updated.id ? updated : bot)))
              }
              onUpgrade={() => openSettings("billing")}
              onSeen={read.markWatchedBotRead}
              tiles={multiview}
              modelPicker={
                chatPreferences.composerModelPicker
                  ? { onConnect: () => openSettings("models") }
                  : null
              }
              onDropFiles={(bot, files) => {
                void composer.sendFilesToTarget(
                  {
                    kind: "bot",
                    id: bot.id,
                    spaceId: bot.spaceId,
                    name: bot.name,
                    notifyOnFinish: bot.notifyOnFinish,
                  },
                  files,
                );
              }}
            />
          </Suspense>
        </div>
      ) : (
        <ChatColumn
          pointAsk={composer.pointAsk}
          pinTarget={groupId ? { groupId } : active ? { botId: active.id } : undefined}
          cartThreadId={view.shownThreadId}
          onJumpToMessage={jumpToReplyMessage}
          chatBackground={chatBackground}
          onEmptyAreaPointerDown={onEmptyAreaPointerDown}
          drawerOpen={mobileSidebarOpen}
          covered={coveredByComputer || (panelCoversChat && !besideComputer)}
          besideComputer={besideComputer}
          findOpen={findOpen}
          findInputRef={findInputRef}
          onCloseFind={() => {
            setFindOpen(false);
            focusComposer();
          }}
          header={
            <>
              <ChatHeader
                onBack={view.back}
                inGroup={inGroup}
                active={active}
                activeGroup={activeGroup}
                activeSnapshot={activeSnapshot}
                panelOpen={chatPanelOpen}
                onOpenNavigation={() => setMobileSidebarOpen(true)}
                onTogglePanel={toggleChatPanel}
                vpn={vpn}
                screenDocked={effectiveScreenDockActive}
                onToggleScreenDock={
                  dockedScreenEnabled ? () => screenDockPreference.set(!screenDockOn) : undefined
                }
                multiviewOpen={multiviewOpen}
                onToggleMultiview={multiviewEnabled ? toggleMultiview : undefined}
              />
              {effectiveScreenDockActive && active && !computerOpen ? (
                <Suspense fallback={null}>
                  <DockedScreen
                    bot={active}
                    computer={computerState.computer}
                    working={view.transcriptProps.running}
                    embeddedScreenUrl={computerControls.embeddedScreenUrl}
                    screenBotId={computerState.screenBotId ?? null}
                    screenFrameKey={computerState.screenFrameKey}
                    heldScreen={computerState.heldScreen}
                    screenFrameRef={computerState.setScreenFrame}
                    onScreenFrameLoad={computerControls.screenProps.onScreenFrameLoad}
                    computerScreenError={computerControls.computerScreenError}
                    computerBooting={computerControls.computerBooting}
                    booting={computerState.booting}
                    onWake={() => void computerControls.wakeComputer()}
                    onRefresh={computerControls.refreshDockedComputer}
                    hasControl={computerControls.hasControl}
                    onTakeControl={computerControls.takeDockedControl}
                    onRelease={(reason) => computerControls.releaseComputer(reason)}
                    onOpenFullWindow={() => void openComputer(active.id)}
                    onClose={() => screenDockPreference.set(false)}
                  />
                </Suspense>
              ) : null}
            </>
          }
          composer={
            <ChatComposerArea
              startSideChat={startSideChat}
              composer={composer}
              inGroup={inGroup}
              groupId={groupId}
              active={active}
              activeGroup={activeGroup}
              activeSnapshot={activeSnapshot}
              meId={userId}
              memberName={view.resolveMemberName}
              recordingSkill={Boolean(recordingSkill)}
              running={composerRunning}
              enterToSend={enterToSend}
              sendColors={userBubble}
              modelPicker={chatPreferences.composerModelPicker ? modelShortcuts.pickerProps : null}
              onBotSaved={(updated) =>
                setBots((current) => current.map((bot) => (bot.id === updated.id ? updated : bot)))
              }
              phoneCallsEnabled={phoneCallsEnabled}
              voiceCall={voiceCall}
              dictationTranscribe={dictationTranscribe}
              artifactTarget={view.artifactTarget}
              mentionTargets={composerMentionTargets}
              agentSkills={agentSkills}
              onSlashOpen={refreshAgentSkills}
              onMentionOpen={onMentionOpen}
              openSettings={openSettings}
              openChatSettings={openChatSettings}
              setPanel={setPanel}
              setModelFocusRequest={setModelFocusRequest}
              vpn={vpn}
              onResumeBot={onResumeBot}
            />
          }
        >
          {showNewBotPrompt ? (
            <div className="grid flex-1 place-items-center">
              <Button onClick={() => dialogs.setCreateBotOpen(true)}>
                <Plus size={16} aria-hidden="true" />
                <Trans>New bot</Trans>
              </Button>
            </div>
          ) : (
            <ChatSwitchFade
              key={activeSnapshot?.threadId}
              className={`flex min-h-0 min-w-0 flex-1 flex-col ${effectiveScreenDockActive && active && !computerOpen ? "-mt-20" : ""}`}
            >
              <LiveTranscript
                thread={thread}
                coarseSnapshot={activeSnapshot}
                inChain={Boolean(view.back)}
                besideComputer={besideComputer}
                floatingHeader
                sideChats={sideChats}
                scrollRef={thread.messageScroll}
                scrollRequest={scrollRequest}
                onScrollRequestHandled={clearScrollRequest}
                {...view.transcriptProps}
                {...composer.transcriptProps}
                markedUnreadMessageId={read.markedUnreadMessageId}
                showToolActivity={showToolActivity}
                unreadAfterSeq={read.unreadAfterSeq}
                {...paging}
                {...view.chainPaging}
                userBubble={userBubble}
                botBubble={botBubble}
                onCallBack={onCallBack}
                onOpenBot={openBot}
                onAnswer={composer.answerMessage}
                onReply={replyToMessage}
                onMarkUnread={markMessageUnread}
                onQuote={quoteMessage}
                onQuoteShortcutChange={registerQuoteShortcut}
                onReact={composer.reactToMessage}
                onJumpToMessage={jumpToReplyMessage}
                onOpenPeerMessages={openPeerMessages}
                onRefresh={refreshActiveThread}
                onBotChanged={refreshBots}
                onAddRoutine={addSkillRoutine}
                voiceReady={voiceReady}
                speakingMessageId={speakingMessageId}
                callHoldsSpeaker={callHoldsSpeaker}
                onSpeak={speakMessage}
                onOpenComputer={computerControls.onOpenComputer}
                onReleaseComputer={computerControls.onReleaseComputer}
                onOpenImportSetup={openImportSetup}
                onOpenApprovalSettings={openApprovalSettings}
                onOpenAgentImport={openAgentImport}
                onConnectModel={() => openSettings("models")}
                rpc={rpc}
                selectMode={selectMode}
                selectedMessageIds={selectedMessageIds}
                deletingMessages={deletingMessages}
                onToggleSelectMessage={handleToggleSelectMessage}
                onExitSelectMode={() => {
                  setSelectMode(false);
                  setSelectedMessageIds(new Set());
                  lastSelectedIdRef.current = null;
                }}
                onEnterSelectMode={
                  deleteTarget
                    ? (message) => {
                        setSelectMode(true);
                        setSelectedMessageIds(new Set([message.id]));
                        lastSelectedIdRef.current = message.id;
                      }
                    : undefined
                }
                onDeleteMessage={
                  deleteTarget
                    ? (message) => void runDeleteMessages({ messageIds: [message.id] })
                    : undefined
                }
                onDeleteFromHere={
                  deleteTarget
                    ? (message) => void runDeleteMessages({ fromMessageId: message.id })
                    : undefined
                }
                onDeleteSelectedMessages={() => {
                  const ids = [...selectedMessageIds];
                  if (ids.length > 0) void runDeleteMessages({ messageIds: ids });
                }}
              />
            </ChatSwitchFade>
          )}
        </ChatColumn>
      )}
    </>
  );
}
