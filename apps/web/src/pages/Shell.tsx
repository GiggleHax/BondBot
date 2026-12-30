import { shownBotThreadId } from "@rakazo/core";
import { toast } from "@rakazo/ui-web";
import { useIsMobile } from "@rakazo/ui-web/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { DeferredBondbotUpdateProvider } from "../components/bondbot-update/DeferredBondbotUpdateProvider";
import { LazyCallCard } from "../components/call/LazyCallCard";
import { PageLoading } from "../components/PageLoading";
import { authClient } from "../lib/auth/auth";
import { toolActivityPreference } from "../lib/chat/tool-activity-preference";
import { composerEnterToSendPreference } from "../lib/composer/composer-enter-to-send-pref";
import { useScreenClipboard } from "../lib/computers/use-screen-clipboard";
import { shrinkScreen } from "../lib/motion/screen-motion";
import { PagesProvider, usePagesForChat } from "../lib/pages/pages";
import { desktopBridge } from "../lib/platform/desktop";
import { useDesktopMacApps } from "../lib/platform/desktop-mac-apps";
import { usePreloadRecoveryState } from "../lib/platform/preload-recovery";
import { bondbotFeatures } from "../lib/preferences/bondbot-features";
import { botsSidebarDensityPreference } from "../lib/preferences/bots-sidebar-density-pref";
import { chatPreferencesQuery, useChatPreferences } from "../lib/preferences/chat-preferences";
import { multiviewOpenPreference } from "../lib/preferences/multiview-pref";
import { queryClient, spaceQueries } from "../lib/query/query";
import { createSpaceRpc, rpcForSpace, selectedSpaceId } from "../lib/query/rpc";
import { SpaceRpcProvider } from "../lib/query/space-rpc";
import { errorText } from "../lib/query/user-error";
import { InboundOriginProvider } from "../lib/routines/inbound-url";
import { useBackLayer } from "../lib/use-back-layer";
import { useRailSpaceSwitch } from "./shell/app-rail";
import { useCreateBots } from "./shell/bots/use-create-bots";
import { useTeaching } from "./shell/bots/use-teaching";
import { ShellChatArea } from "./shell/chat/area/shell-chat-area";
import { useChatMenu } from "./shell/chat/chat-context-menu";
import { HelperDetailsContext, useHelperDetails } from "./shell/chat/helper-details";
import type { Transcript } from "./shell/chat/live-transcript";
import { useSelectMessagesRequest } from "./shell/chat/selection/use-select-messages-request";
import { useChatRead } from "./shell/chat/use-chat-read";
import { useMessageActions } from "./shell/chat/use-message-actions";
import { useMessageJump } from "./shell/chat/use-message-jump";
import { useReadAloud } from "./shell/chat/use-read-aloud";
import { useThreadState } from "./shell/chat/use-thread-state";
import { useThreadSync } from "./shell/chat/use-thread-sync";
import { useTranscriptView } from "./shell/chat/use-transcript-view";
import type { ChatComposerArea } from "./shell/composer/chat-composer-area";
import { useComposerActions } from "./shell/composer/use-composer-actions";
import { useComposerMentions } from "./shell/composer/use-composer-mentions";
import { useComposerModelShortcuts } from "./shell/composer/use-composer-model-shortcuts";
import type { PendingVpnChoice } from "./shell/computer-vpn-control";
import { useBotPanelComputer } from "./shell/computers/use-bot-panel-computer";
import { useComputerControls, useComputerState } from "./shell/computers/use-computer";
import { useComputerChat, usePanelBehindComputer } from "./shell/computers/use-computer-chat";
import { useShellViewModes } from "./shell/computers/use-shell-view-modes";
import { useFleetShell } from "./shell/fleet/FleetShellHost";
import { useMultiviewTiles } from "./shell/multiview/use-multiview-tiles";
import { usePointAsk } from "./shell/point-ask/use-point-ask";
import { ShellModalsHost } from "./shell/shell-modals-host";
import { useSideChats } from "./shell/side-chat/use-side-chats";
import { ShellSidePanel } from "./shell/side-panel";
import { ArchivedChats } from "./shell/sidebar/archived-chats";
import { useBulkScreens } from "./shell/sidebar/bulk/use-bulk-screens";
import type { BulkBotTarget } from "./shell/sidebar/bulk-bot-actions";
import type { BulkDialogState } from "./shell/sidebar/bulk-bot-dialogs";
import { ShellSidebar } from "./shell/sidebar/shell-sidebar";
import { BotsSidebarLayout } from "./shell/sidebar/sidebar-layout";
import { SidebarMarqueeBox } from "./shell/sidebar/sidebar-marquee-box";
import { SidebarRoster } from "./shell/sidebar/sidebar-roster";
import { SnoozedChats } from "./shell/sidebar/snoozed-chats";
import { useBulkBotSelection } from "./shell/sidebar/use-bulk-bot-selection";
import { useChatSnooze } from "./shell/sidebar/use-chat-snooze";
import { useMobileSidebar } from "./shell/sidebar/use-mobile-sidebar";
import { useSidebarExpansion } from "./shell/sidebar/use-sidebar-expansion";
import { useInboxNavigation } from "./shell/sidebar/use-sidebar-scroll";
import { useSidebarSearch } from "./shell/sidebar/use-sidebar-search";
import { useSidebarView } from "./shell/sidebar/use-sidebar-view";
import { useSpaceSnoozeClock } from "./shell/sidebar/use-snooze-clock";
import {
  useRosterDrop,
  useSpaceBootstrap,
  useSpaceRoster,
  useSpaceRosterSeed,
} from "./shell/sidebar/use-space-roster";
import { useSpaceEpoch } from "./shell/space-switch";
import { useActiveChat } from "./shell/use-active-chat";
import { useBotCall } from "./shell/use-bot-call";
import { useBrowserNotifications } from "./shell/use-browser-notifications";
import { useComputerVpn } from "./shell/use-computer-vpn";
import { useReportedUiLocale } from "./shell/use-reported-ui-locale";
import {
  chatSettingsOpener,
  useRightPanel,
  useRightPanelRestore,
  useShellPanelCallbacks,
} from "./shell/use-right-panel";
import { useRoutineEditor } from "./shell/use-routine-editor";
import { useRoutineList } from "./shell/use-routine-list";
import { useShellDialogs } from "./shell/use-shell-dialogs";
import { chatAlertRoute, useShellNavigation } from "./shell/use-shell-navigation";
import { useShellReadyMarks } from "./shell/use-shell-ready-marks";
import { useShellSettings } from "./shell/use-shell-settings";
import { useShellShortcutActions } from "./shell/use-shell-shortcut-actions";
import { useShellStatus } from "./shell/use-shell-status";
import { useSpaceActions } from "./shell/use-space-actions";
import { useOpenSpaceChat } from "./shell/use-space-switch";

export function ShellPage() {
  const spaceEpoch = useSpaceEpoch();
  const inbox = useInboxNavigation();
  return <SpaceShell key={spaceEpoch} inbox={inbox} />;
}

function SpaceShell({ inbox }: { inbox: ReturnType<typeof useInboxNavigation> }) {
  const { botId, groupId } = useParams();
  const [shellSpaceId] = useState(selectedSpaceId);
  const [landingRpc] = useState(() => createSpaceRpc(shellSpaceId));
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  // Held from the first render, so Cmd/Ctrl+N works before the sidebar has data.
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const { seed, startChat } = useSpaceRosterSeed(userId ?? null, shellSpaceId, botId, groupId);
  const {
    navigate,
    navigationRevision,
    overlayRevision,
    alive,
    searchParams,
    setSearchParams,
    searchParamsRef,
    redirectKeepingOverlay,
    overlay,
    setOverlay,
  } = useShellNavigation();
  const roster = useSpaceRoster({ rpc: landingRpc, seed, navigate, redirectKeepingOverlay });
  const {
    groups,
    setGroups,
    groupsRef,
    bots,
    setBots,
    botsRef,
    botSections,
    spaces,
    setSpaces,
    firstBotDue,
    archivedBots,
    archivedGroups,
    initialBotsLoaded,
    initialLoadFailed,
    bootstrapMe,
    setBootstrapMe,
    refreshBots,
  } = roster;
  // Resuming a paused default must not redirect actions away from the visible chat.
  const openSpaceId = shellSpaceId ?? bootstrapMe?.spaceId ?? null;
  const rpc = openSpaceId ? rpcForSpace(openSpaceId) : landingRpc;
  const queries = spaceQueries(userId ?? null, openSpaceId);
  const snoozeNow = useSpaceSnoozeClock(bots, groups, spaces);
  const snooze = useChatSnooze({
    rpc,
    openSpaceId: bootstrapMe?.spaceId,
    setBots,
    setGroups,
    setSpaces,
    refreshBots,
  });
  const { collapsedSidebarSections, toggleSidebarSection } = useSidebarExpansion(userId);
  const { data: me } = useQuery({
    ...chatPreferencesQuery(queries, userId),
    placeholderData: bootstrapMe && bootstrapMe.userId === userId ? bootstrapMe : undefined,
  });
  const chatPreferences = useChatPreferences(me?.chatPreferences);
  const thread = useThreadState(chatPreferences.streamReplies);
  const { snapshot } = thread;
  const botsSidebarDensity = botsSidebarDensityPreference.use();
  const rightPanel = useRightPanel({ searchParams, setSearchParams });
  const { panel, modelFocusRequest, setModelFocusRequest } = rightPanel;
  const [peerConversation, setPeerConversation] = usePreloadRecoveryState<{
    peerBotId: string;
    peerBotName: string;
  } | null>("peerConversation", null);
  const dialogs = useShellDialogs();
  const {
    agentSkills,
    refreshAgentSkills,
    messagingEnabled: messagingSurfaceEnabled,
    messagingProviders,
    messagingIdentities,
    chatConnections,
    voiceStatus,
  } = useShellStatus(queries, Boolean(session.data?.user), {
    loadSkills: overlay?.kind === "skills",
    // The command palette lists messaging too.
    loadMessaging:
      panel === "settings" ||
      panel === "routines" ||
      panel === "routine" ||
      overlay !== null ||
      dialogs.commandPaletteOpen,
  });
  const { mobileSidebarOpen, setMobileSidebarOpen, swipeHandlers } = useMobileSidebar(
    overlay ? () => setOverlay(null) : undefined,
  );
  const search = useSidebarSearch({ rpc, navigate, setMobileSidebarOpen });
  const isMobileSidebar = useIsMobile();
  const pages = usePagesForChat();
  const openSpaceChatRef = useRef<(spaceId: string, path: string) => void>(() => {});
  const sidebar = useSidebarView({
    filter: inbox.filter,
    roster,
    setFilter: inbox.setFilter,
    userId,
    isMobile: isMobileSidebar,
    bootstrapMe,
    spaces,
    bots,
    groups,
    botSections,
    searchQuery: search.query,
    now: snoozeNow,
    openSpaceChat: openSpaceChatRef,
  });
  const allSidebarBots = useMemo(() => {
    const byId = new Map<string, BulkBotTarget>();
    for (const bot of bots) byId.set(bot.id, bot);
    for (const space of spaces) {
      for (const bot of space.bots) {
        if (!byId.has(bot.id)) byId.set(bot.id, bot);
      }
    }
    return [...byId.values()];
  }, [bots, spaces]);
  const orderedVisibleBotIds = useMemo(
    () =>
      sidebar.sidebarGroups.flatMap((group) =>
        group.bots.flatMap((item) => (item.kind === "bot" ? [item.chat.id] : [])),
      ),
    [sidebar.sidebarGroups],
  );
  const allBotIds = useMemo(() => new Set(allSidebarBots.map((bot) => bot.id)), [allSidebarBots]);
  const sidebarScrollElRef = useRef<HTMLDivElement | null>(null);
  const attachSidebarScrollRef = useCallback(
    (node: HTMLDivElement | null) => {
      sidebarScrollElRef.current = node;
      return inbox.scrollRef(node);
    },
    [inbox.scrollRef],
  );
  const bulk = useBulkBotSelection({
    orderedBotIds: orderedVisibleBotIds,
    allBotIds,
    active:
      !sidebar.mini &&
      !sidebar.hidden &&
      (!isMobileSidebar || mobileSidebarOpen) &&
      !search.showSpaceSearch,
    scrollContainerRef: sidebarScrollElRef,
  });
  const [bulkDialog, setBulkDialog] = useState<BulkDialogState>(null);
  const bulkSelectedBots = useMemo(
    () => allSidebarBots.filter((bot) => bulk.selectedIds.has(bot.id)),
    [allSidebarBots, bulk.selectedIds],
  );
  const {
    inGroup,
    routeChat,
    active,
    activeGroup,
    activeBotId,
    activeGroupId,
    userBubble,
    botBubble,
    chatBackground,
  } = useActiveChat({ botId, groupId, startChat, bots, groups, now: snoozeNow, openSpaceId });
  const { call, onCallBack, voiceCall, voice } = useBotCall({
    bot: inGroup ? undefined : active,
    phoneCallsEnabled: Boolean(bootstrapMe?.phoneCallsEnabled),
    voiceStatus,
    openVoiceSettings: () => openSettings("voice"),
    spaceId: openSpaceId,
  });
  const { multiviewOpen, toggleMultiview, screenDockActive, openBot, selectBot } =
    useShellViewModes({ inGroup, hasActiveBot: Boolean(active), navigate, setMobileSidebarOpen });
  const multiview = useMultiviewTiles({
    spaceId: bootstrapMe?.spaceId ?? shellSpaceId ?? "default",
    bots,
    activeBotId: active?.id,
    open: multiviewOpen,
  });
  const computerState = useComputerState({
    rpc,
    panel: multiviewOpen ? null : panel,
    activeId: active?.id,
    activeBotId,
    docked: screenDockActive && !multiviewOpen,
  });
  const { computerOpen, setComputerOpen, commitComputer } = computerState;
  const { topPanel, setPanel } = usePanelBehindComputer(rightPanel, computerState);
  const botNames = useMemo(() => new Map(bots.map((bot) => [bot.id, bot.name])), [bots]);
  const vpn = useComputerVpn({
    rpc,
    spaceId: bootstrapMe?.spaceId ?? selectedSpaceId() ?? undefined,
    refreshBots,
    openVpnSettings: () => openSettings("vpn"),
    botNames,
    onOpenBotVpn: openBot,
  });
  const [teamVpnChoice, setTeamVpnChoice] = useState<PendingVpnChoice | null>(null);
  // On a phone, the Back gesture closes the newest open layer instead of leaving the app.
  useBackLayer(multiviewOpen, () => multiviewOpenPreference.set(false), isMobileSidebar);
  // The chat list is the phone's home screen, so it is not a Back layer (see useMobileSidebar).
  useBackLayer(Boolean(panel), () => setPanel(null), isMobileSidebar);
  useBackLayer(computerOpen, () => shrinkScreen(() => setComputerOpen(false)), isMobileSidebar);
  useReportedUiLocale(rpc, bootstrapMe?.locale);
  useScreenClipboard();
  const rosterSignals = useSpaceBootstrap({
    roster,
    thread,
    commitComputer,
    userId,
    shellSpaceId,
    seed,
    startChat,
    botId,
    groupId,
    chat: groupId ? { groupId } : active ? { botId: active.id } : undefined,
    navigate,
    redirectKeepingOverlay,
    openSpaceChat: openSpaceChatRef,
  });
  const { notifyBrowserForEvent, flushPendingBrowserNotifications } = useBrowserNotifications(
    bots,
    botsRef,
    {
      rpc: landingRpc,
      activeBotId,
      activeGroupId,
      notificationSounds: me?.chatPreferences?.notificationSounds,
      openChat: (chat) => {
        setMobileSidebarOpen(false);
        if (chat.spaceId && chat.spaceId !== shellSpaceId)
          openSpaceChatRef.current(chat.spaceId, chatAlertRoute(chat));
        else navigate(chatAlertRoute(chat));
      },
      meId: userId,
      groupsRef,
      roster: rosterSignals,
    },
  );
  useDesktopMacApps(rpc, shellSpaceId, inGroup ? undefined : active?.id);
  const live = voiceStatus?.ready && voiceStatus.realtime && !voiceStatus.realtimeOnly;
  const pointAsk = usePointAsk({ bots, activeBotId: active?.id, navigate, me: bootstrapMe, live });
  const covered = multiview.coveredBotId ?? (mobileSidebarOpen || undefined);
  const view = useTranscriptView({
    snapshot,
    inGroup,
    groupId,
    active,
    activeGroup,
    bots,
    archivedBots,
    meId: userId,
  });
  const read = useChatRead({
    snapshot: searchParams.get("m") ? null : snapshot,
    rpc,
    active,
    groupId,
    activeGroup,
    setBots,
    setGroups,
    snoozeNow,
    hidden: !!view.back || (pointAsk !== null && pointAsk.state.phase !== "panel"),
    covered,
  });
  const {
    refreshThread,
    refreshGroupThread,
    refreshThreadRef,
    refreshGroupThreadRef,
    refreshActiveThread,
    paging,
    terminalRunReceipts,
  } = useThreadSync({
    rpc,
    queries,
    thread,
    computerState,
    seed,
    active,
    inGroup,
    groupId,
    activeGroup,
    activeBotId,
    activeGroupId,
    botsRef,
    searchParamsRef,
    refreshBots,
    notifyBrowserForEvent,
    meId: userId,
    enabled: !multiviewOpen,
  });
  const {
    editorProps: routineEditorProps,
    deleteDialogProps: deleteRoutineDialogProps,
    editingRoutine,
    restoreRoutine,
    editRoutine,
    startRoutine,
    runFromList,
    resetRoutineTarget,
    leaveRoutine,
    addSkillRoutine,
  } = useRoutineEditor({
    rpc,
    active,
    activeBotId,
    timezone: bootstrapMe?.timezone,
    inboundOrigin: bootstrapMe?.inboundOrigin,
    setBots,
    refreshThread,
    openGroup: (id) => navigate(`/app/g/${id}`),
    setPanel,
    onConnectApps: () => setOverlay({ kind: "integrations" }),
    messagingIdentities,
    chatConnections,
    messagingProviders,
  });
  // Until this visit's read lands, a bot shows the skills it had last time.
  const activeTaughtSkills = !active
    ? []
    : thread.taughtSkillsBotId === active.id
      ? thread.taughtSkills
      : (queryClient.getQueryData(queries.skills.list.queryKey({ input: { botId: active.id } })) ??
        []);
  const recordingSkill = activeTaughtSkills.find((skill) => skill.status === "recording") ?? null;
  const modelShortcuts = useComposerModelShortcuts({
    botId: inGroup ? undefined : active?.id,
    enabled: chatPreferences.composerModelPicker && !recordingSkill,
  });
  const {
    chatPanelOpen,
    toggleChatPanel,
    focusComposer,
    registerQuoteShortcut,
    shortcutsOpen,
    setShortcutsOpen,
    findOpen,
    closeFind,
    findInputRef,
  } = useShellShortcutActions({
    botId,
    groupId,
    active,
    activeGroup,
    bots,
    botSections,
    snoozeNow,
    navigate,
    selectBot,
    setCommandPaletteOpen: dialogs.setCommandPaletteOpen,
    setCreateMenuOpen,
    setOverlay,
    panel: topPanel,
    setPanel,
    panelOverlays: rightPanel.panelOverlays,
    computerOpen,
    isMobileSidebar,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    sidebar,
    openSidebarSearch: () => search.setSearchOpen(true),
    modelShortcuts,
    refreshThread,
  });
  const {
    settingsSpaceId,
    settingsSpace,
    openSettings,
    openSpaceSettings,
    openApprovalSettings,
    openImportSetup,
    openAgentImport,
  } = useShellSettings({
    approvalOverrides: () => queryClient.fetchQuery(queries.spaceSettings.overrides.queryOptions()),
    overlay,
    setOverlay,
    searchParams,
    setSearchParams,
    spaces,
    currentSpaceId: selectedSpaceId() ?? bootstrapMe?.spaceId ?? null,
    rosterRefreshed: roster.rosterRefreshed,
    refreshActiveThread,
  });
  const openSpaceChat = useOpenSpaceChat({
    bootstrapSpaceId: bootstrapMe?.spaceId,
    userId,
    navigate,
    navigationRevision,
    overlayRevision,
    closeMobileSidebar: () => setMobileSidebarOpen(false),
    beginSpaceSwitch: roster.beginSpaceSwitch,
  });
  const openSpaceChatLeavingMultiview = useCallback(
    (targetSpaceId: string, path: string) => {
      multiviewOpenPreference.set(false);
      openSpaceChat(targetSpaceId, path);
    },
    [openSpaceChat],
  );
  useLayoutEffect(() => {
    openSpaceChatRef.current = openSpaceChat;
  }, [openSpaceChat]);
  useRailSpaceSwitch(openSpaceChat);
  const { activeSnapshot, transcript, composerRunning } = view;
  const sideChats = useSideChats(rpc, userId, view, setPanel);
  const { composerMentionTargets, footerLogos, onMentionOpen } = useComposerMentions({
    activeBot: active ?? undefined,
    spaceId: openSpaceId,
    userId,
    rpc,
    queries,
    bots,
    groups,
    groupId,
    integrationsOpen:
      overlay?.kind === "integrations" ||
      (overlay?.kind === "settings" && overlay.section === "integrations"),
    initialBotsLoaded,
    mentionsActive: false,
  });
  // Hide the prompt while navigating to onboarding or reopening a group chat.
  const showNewBotPrompt =
    initialBotsLoaded &&
    bots.length === 0 &&
    !activeGroup &&
    !routeChat?.groupId &&
    (groups.length > 0 ||
      archivedBots.length > 0 ||
      archivedGroups.length > 0 ||
      spaces.some((space) => space.hasContent) ||
      // Someone who has chatted before, in a new organization: nothing is on its way to them.
      !firstBotDue);
  const shellReady =
    initialBotsLoaded &&
    (inGroup
      ? Boolean(activeGroup && activeSnapshot)
      : bots.length === 0 || Boolean(active && activeSnapshot));
  useShellReadyMarks({
    botsLoaded: initialBotsLoaded,
    active,
    snapshotBotId: snapshot?.botId,
    ready: shellReady,
  });
  const { scrollRequest, clearScrollRequest, jumpToReplyMessage } = useMessageJump({
    exitChain: view.back,
    rpc,
    queries,
    thread,
    commitComputer,
    transcript,
    active,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    searchParams,
    setSearchParams,
    setPanel,
    setPanelState: rightPanel.setPanelState,
    editRoutine,
    resetRoutineTarget,
  });
  const helper = useHelperDetails(activeSnapshot?.messages, topPanel, setPanel, jumpToReplyMessage);
  const computerControls = useComputerControls({
    rpc,
    state: computerState,
    panel,
    active,
    docked: screenDockActive,
    bots,
    botsRef,
    activeBotId,
    activeGroupId,
    runStatus: snapshot?.run?.status,
    sandboxProvider: bootstrapMe?.sandboxProvider,
    refreshThread,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    onUpgrade: () => openSettings("billing"),
    onSendError: (message) => composer.setSendError(message),
  });
  const { computerBot } = computerControls;
  const chatFits = !isMobileSidebar && !recordingSkill && !multiviewOpen;
  const computerChat = useComputerChat(computerOpen ? computerBot : undefined, active, chatFits);
  const fleetShell = useFleetShell({
    bots,
    vpn,
    multiview,
    openBot,
    openSpaceChat,
    currentSpaceId: bootstrapMe?.spaceId ?? shellSpaceId ?? undefined,
  });
  const composerOptions = {
    chainReplyId: view.chainReplyId,
    rpc,
    queries,
    spaceId: openSpaceId,
    pageSession: pages.session,
    activeId: active?.id,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    botsRef,
    bootstrapMe,
    pointAsk,
    activeSnapshot,
    navigate,
    refreshBots,
    refreshThreadRef,
    refreshGroupThreadRef,
    updateSnapshot: thread.updateSnapshot,
    terminalRunReceipts,
    computerRef: computerState.computerRef,
    commitComputer,
    clearReadBoundary: read.clearReadBoundary,
    flushPendingBrowserNotifications,
  };
  const composer = useComposerActions(composerOptions);
  const { stopRun } = composer;
  const { speakingMessageId, speakMessage, callHoldsSpeaker } = useReadAloud({
    active,
    snapshot,
    callBotId: call?.botId,
    activeBotId,
    sentRunIds: composer.sentRunIds,
    pendingSendBotId: composer.pendingSendBotId,
    openVoiceSettings: () => openSettings("voice"),
  });
  const routineList = useRoutineList({
    rpc,
    queries,
    thread,
    active,
    inGroup,
    activeBotId,
    refreshThread,
    startRoutine,
    runFromList,
    stopRun,
    setSendError: composer.setSendError,
  });
  const openChatSettingsRaw = chatSettingsOpener(
    rightPanel,
    userId,
    bootstrapMe?.spaceId,
    openSpaceChat,
    navigate,
  );
  function openChatSettings(kind: "bot" | "group", id: string, spaceId = bootstrapMe?.spaceId) {
    multiviewOpenPreference.set(false);
    setMobileSidebarOpen(false);
    openChatSettingsRaw(kind, id, spaceId);
  }
  useRightPanelRestore({
    rightPanel,
    userId,
    spaceId: bootstrapMe?.spaceId,
    inGroup,
    panelTarget: inGroup ? activeGroup?.id : active?.id,
    activeId: active?.id,
    routines: thread.routines,
    routinesBotId: thread.routinesBotId,
    searchParams,
    editingRoutineId: editingRoutine?.id,
    restoreRoutine,
    leaveRoutine,
  });
  const rosterDrop = useRosterDrop({
    rpc,
    bots,
    spaces,
    openSpaceId: bootstrapMe?.spaceId,
    reorderRosterBot: roster.reorderRosterBot,
    refreshBots,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    activeGroupId,
    setSendError: composer.setSendError,
  });

  const { replyToMessage, quoteMessage, markMessageUnread } = useMessageActions({
    activeId: active?.id,
    groupId,
    replyToMessage: composer.replyToMessage,
    addQuote: composer.addQuote,
    focusComposer,
    quoteBlocked: computerChat.covered || mobileSidebarOpen || Boolean(isMobileSidebar && panel),
    markBotUnread: read.markBotUnread,
    markGroupUnreadFrom: read.markGroupUnreadFrom,
  });
  const { teachBusy, stopTeaching, refreshActiveTeaching } = useTeaching({
    activeId: active?.id,
    rpc,
    queries,
    thread,
    activeBotId,
    refreshThreadRef,
    closeComputer: () => setComputerOpen(false),
  });

  const { renameSpace, removeSpace, leftSpace } = useSpaceActions({
    alive,
    setSpaces,
    refreshBots,
    bootstrapMe,
    closePanel: () => setPanel(null),
  });
  const { enteringBots, openCreatedBot, createBot } = useCreateBots({
    roster,
    navigate,
    navigationRevision,
    setPanel,
    openSpaceChat,
    refreshVpn: vpn.refreshVpn,
    closeCreateDialog: () => dialogs.setCreateBotOpen(false),
    startFocusPrompt: composer.startFocusPrompt,
  });

  const multiviewEnabled = bondbotFeatures.multiview.use();
  const bulkMenuBots =
    bulkSelectedBots.length >= 2 || (bulk.allSelected && bulkSelectedBots.length >= 1)
      ? bulkSelectedBots
      : [];
  const { openBulkScreens, canOpenBulkScreens } = useBulkScreens({
    bots,
    currentSpaceId: bootstrapMe?.spaceId ?? shellSpaceId,
    activeBotId: active?.id,
    isMobile: isMobileSidebar,
    multiview,
    bulk,
    bulkBots: bulkMenuBots,
    orderedVisibleBotIds,
    setMobileSidebarOpen,
  });
  const { selectMessagesRequest, requestSelectMessages, handleSelectMessagesHandled } =
    useSelectMessagesRequest();
  const toggleBotPaused = useCallback(
    (target: { id: string; spaceId: string; paused: boolean }) => {
      void rpc.bots
        .setPaused(
          { botId: target.id, paused: target.paused },
          { context: { spaceId: target.spaceId } },
        )
        .then(() => refreshBots())
        .catch((error: unknown) =>
          toast.error(
            errorText(error, target.paused ? "Could not pause bot" : "Could not resume bot"),
          ),
        );
    },
    [rpc, refreshBots],
  );
  const chatMenu = useChatMenu({
    bots,
    groups,
    bulkBots: bulkMenuBots,
    spaces,
    onOpenBulkDialog: setBulkDialog,
    onViewBulkScreens: multiviewEnabled && canOpenBulkScreens ? openBulkScreens : undefined,
    rpc,
    sections: botSections,
    spaceId: bootstrapMe?.spaceId,
    setSpaces,
    refreshBots,
    read,
    snooze,
    dialogs,
    openChatSettings,
    openSpaceChat,
    vpn,
    onTeamVpnConfirm: setTeamVpnChoice,
    onSelectMessagesForBot: (targetBotId, botSpaceId) => {
      const currentSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId;
      requestSelectMessages(targetBotId, Boolean(botSpaceId && botSpaceId !== currentSpaceId));
      openSpaceChatLeavingMultiview(botSpaceId, `/app/${targetBotId}`);
    },
  });
  const panelCb = useShellPanelCallbacks(
    roster,
    rightPanel,
    dialogs,
    openSettings,
    computerOpen,
    Boolean(helper.panel),
    computerControls.holdComputerRecovery,
  );
  const showToolActivity = toolActivityPreference.use();
  const enterToSend = composerEnterToSendPreference.use();
  const botPanelOpen = panel === "settings" || panel === "routines" || panel === "pages";
  const { onExpandDisk, computerUsage, computerPanel } = useBotPanelComputer({
    botPanelOpen,
    active,
    multiviewOpen,
    computerState,
    computerControls,
    screenDockActive,
    bootstrapMe,
    setBootstrapMe,
    openSettings,
  });
  if (!initialBotsLoaded && !initialLoadFailed) return <PageLoading />;
  const sideChatPanelProps =
    panel === "side-chat"
      ? sideChats.panel({
          composerOptions,
          composerProps: {
            startSideChat: sideChats.start,
            composer,
            inGroup,
            groupId,
            active,
            activeGroup,
            activeSnapshot,
            meId: userId,
            memberName: view.resolveMemberName,
            recordingSkill: Boolean(recordingSkill),
            running: composerRunning,
            enterToSend,
            sendColors: userBubble,
            modelPicker: chatPreferences.composerModelPicker ? modelShortcuts.pickerProps : null,
            onBotSaved: panelCb.onBotSaved,
            phoneCallsEnabled: bootstrapMe?.phoneCallsEnabled === true,
            voiceCall,
            dictationTranscribe: voiceStatus ? Boolean(voiceStatus.transcribe) : undefined,
            artifactTarget: view.artifactTarget,
            mentionTargets: composerMentionTargets,
            agentSkills,
            onSlashOpen: refreshAgentSkills,
            onMentionOpen,
            openSettings,
            openChatSettings,
            setPanel,
            onDismissPanel: panelCb.onDismissPanel,
            setModelFocusRequest,
          } satisfies ComponentProps<typeof ChatComposerArea>,
          transcriptProps: {
            sideChats: sideChats.receipts,
            scrollRef: thread.messageScroll,
            besideComputer: computerChat.beside,
            scrollRequest,
            onScrollRequestHandled: clearScrollRequest,
            ...view.transcriptProps,
            ...composer.transcriptProps,
            markedUnreadMessageId: read.markedUnreadMessageId,
            showToolActivity,
            unreadAfterSeq: read.unreadAfterSeq,
            ...paging,
            ...view.chainPaging,
            userBubble,
            botBubble,
            onCallBack,
            onOpenBot: openBot,
            onReply: replyToMessage,
            onMarkUnread: markMessageUnread,
            onQuote: quoteMessage,
            onQuoteShortcutChange: registerQuoteShortcut,
            onJumpToMessage: jumpToReplyMessage,
            onOpenPeerMessages: setPeerConversation,
            onRefresh: refreshActiveThread,
            onBotChanged: refreshBots,
            onAddRoutine: addSkillRoutine,
            voiceReady: Boolean(voiceStatus?.ready && voiceStatus.synthesize !== false),
            speakingMessageId,
            callHoldsSpeaker,
            onSpeak: speakMessage,
            onOpenComputer: computerControls.onOpenComputer,
            onReleaseComputer: computerControls.onReleaseComputer,
            onOpenImportSetup: openImportSetup,
            onOpenAgentImport: openAgentImport,
            onOpenApprovalSettings: openApprovalSettings,
            onConnectModel: () => openSettings("models"),
          } satisfies ComponentProps<typeof Transcript>,
        })
      : undefined;
  const shell = (
    <BotsSidebarLayout
      userId={userId}
      sidebar={sidebar}
      computerOpen={computerOpen}
      data-testid="shell-root"
      data-ready={shellReady}
      className={`relative flex h-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground/90 [&[data-resizing-sidebar]_*[data-slot=sidebar-gap]]:transition-none [&[data-resizing-sidebar]_*[data-slot=sidebar-container]]:transition-none ${
        bulk.marqueeRect || bulk.externalMarqueeRect ? "select-none" : ""
      }`}
      {...swipeHandlers}
    >
      <ShellSidebar
        scrollRef={attachSidebarScrollRef}
        isMobile={isMobileSidebar}
        mobileOpen={mobileSidebarOpen}
        setMobileOpen={setMobileSidebarOpen}
        density={botsSidebarDensity}
        collapsed={sidebar.collapsed}
        mini={sidebar.mini}
        createMenuOpen={createMenuOpen}
        setCreateMenuOpen={setCreateMenuOpen}
        search={search}
        bots={bots}
        setPanel={setPanel}
        navigate={navigate}
        openNewSection={() => dialogs.setNewSectionTarget({ kind: "empty" })}
        setNewSpaceOpen={dialogs.setNewSpaceOpen}
        setCreateBotOpen={dialogs.setCreateBotOpen}
        chatMenu={chatMenu}
        pins={{ rpc, queries, enabled: Boolean(bootstrapMe?.spaceId), onOpenPage: pages.open }}
        roster={
          <SidebarRoster
            mini={sidebar.mini}
            searching={Boolean(search.query.trim())}
            inbox={sidebar.inbox}
            setFilter={inbox.setFilter}
            sidebarGroups={sidebar.sidebarGroups}
            collapsedSidebarSections={collapsedSidebarSections}
            bootstrapMe={bootstrapMe}
            botSections={botSections}
            spaces={spaces}
            rosterDropKey={rosterDrop.rosterDropKey}
            setRosterDropKey={rosterDrop.setRosterDropKey}
            rosterDropAction={rosterDrop.rosterDropAction}
            applyRosterDrop={rosterDrop.applyRosterDrop}
            openSpaceChat={openSpaceChatLeavingMultiview}
            openSpaceSettings={openSpaceSettings}
            setRenameSectionTarget={dialogs.setRenameSectionTarget}
            setDeleteSectionTarget={dialogs.setDeleteSectionTarget}
            toggleSidebarSection={toggleSidebarSection}
            inGroup={inGroup}
            active={active}
            selectedBotIds={multiview.highlightedBotIds}
            activeGroup={activeGroup}
            botsSidebarDensity={botsSidebarDensity}
            dismissedRunErrorIds={composer.dismissedRunErrorIds}
            displayedRunError={composer.displayedRunError}
            draggedBotId={rosterDrop.draggedBotId}
            setDraggedBotId={rosterDrop.setDraggedBotId}
            chatMenu={chatMenu}
            reorderRosterBot={roster.reorderRosterBot}
            activeSnapshot={activeSnapshot}
            vpn={vpn}
            bulk={bulk}
            enteringBots={enteringBots}
            onToggleBotPaused={toggleBotPaused}
            onDropFilesOnChat={(target, files) => {
              void composer.sendFilesToTarget(target, files, {
                recordingSkillBotId: recordingSkill ? active?.id : undefined,
                onAccepted: () =>
                  openSpaceChatLeavingMultiview(
                    target.spaceId,
                    target.kind === "bot" ? `/app/${target.id}` : `/app/g/${target.id}`,
                  ),
              });
            }}
          />
        }
        archived={
          <>
            <SnoozedChats
              snoozed={sidebar.snoozed}
              showSpaceSearch={search.showSpaceSearch}
              now={snoozeNow}
              snooze={snooze}
              openSpaceChat={openSpaceChatLeavingMultiview}
            />
            <ArchivedChats
              archivedBots={archivedBots}
              archivedGroups={archivedGroups}
              showSpaceSearch={search.showSpaceSearch}
              rpc={rpc}
              refreshBots={refreshBots}
              setDeleteTarget={dialogs.setDeleteTarget}
              setDeleteGroupTarget={dialogs.setDeleteGroupTarget}
            />
          </>
        }
        user={session.data?.user}
        changelog={{ me: bootstrapMe, rpc, onMeUpdated: setBootstrapMe }}
        billingEnabled={bootstrapMe?.billingEnabled}
        navLinks={desktopBridge() ? [] : (bootstrapMe?.navLinks ?? [])}
        openSettings={openSettings}
        openSkills={() => setOverlay({ kind: "skills" })}
        openTemplates={() => setOverlay({ kind: "templates" })}
        openAgentImport={() => setOverlay({ kind: "import" })}
        footerLogos={footerLogos}
        openSpaceChat={openSpaceChatLeavingMultiview}
        multiviewOpen={multiviewOpen}
        onToggleMultiview={multiviewEnabled ? toggleMultiview : undefined}
        bulk={bulk}
        hasSelectableBots={orderedVisibleBotIds.length > 0}
        fleetShell={fleetShell}
      />
      <HelperDetailsContext value={helper.context}>
        <ShellChatArea
          rpc={rpc}
          queries={queries}
          userId={userId}
          shellSpaceId={shellSpaceId}
          chatPreferences={chatPreferences}
          multiview={multiview}
          userBubble={userBubble}
          botBubble={botBubble}
          chatBackground={chatBackground}
          active={active}
          activeGroup={activeGroup}
          inGroup={inGroup}
          groupId={groupId}
          view={view}
          composer={composer}
          vpn={vpn}
          computerState={computerState}
          computerControls={computerControls}
          thread={thread}
          scrollRequest={scrollRequest}
          clearScrollRequest={clearScrollRequest}
          jumpToReplyMessage={jumpToReplyMessage}
          read={read}
          paging={paging}
          startSideChat={sideChats.start}
          sideChats={sideChats.receipts}
          refreshActiveThread={refreshActiveThread}
          replyToMessage={replyToMessage}
          quoteMessage={quoteMessage}
          markMessageUnread={markMessageUnread}
          registerQuoteShortcut={registerQuoteShortcut}
          openBot={openBot}
          openPeerMessages={setPeerConversation}
          addSkillRoutine={addSkillRoutine}
          speakingMessageId={speakingMessageId}
          speakMessage={speakMessage}
          callHoldsSpeaker={callHoldsSpeaker}
          openImportSetup={openImportSetup}
          openAgentImport={openAgentImport}
          openApprovalSettings={openApprovalSettings}
          recordingSkill={recordingSkill}
          composerMentionTargets={composerMentionTargets}
          agentSkills={agentSkills}
          refreshAgentSkills={refreshAgentSkills}
          onMentionOpen={onMentionOpen}
          modelShortcuts={modelShortcuts}
          openSettings={openSettings}
          openChatSettings={openChatSettings}
          setPanel={setPanel}
          setModelFocusRequest={setModelFocusRequest}
          dialogs={dialogs}
          isMobileSidebar={isMobileSidebar}
          mobileSidebarOpen={mobileSidebarOpen}
          setMobileSidebarOpen={setMobileSidebarOpen}
          panelCoversChat={rightPanel.panelCoversChat}
          besideComputer={computerChat.beside}
          coveredByComputer={computerChat.covered}
          chatPanelOpen={chatPanelOpen}
          toggleChatPanel={toggleChatPanel}
          findOpen={findOpen}
          setFindOpen={(open) => {
            if (!open) closeFind();
          }}
          findInputRef={findInputRef}
          focusComposer={focusComposer}
          onCallBack={onCallBack}
          voiceCall={voiceCall}
          voiceReady={Boolean(voiceStatus?.ready && voiceStatus.synthesize !== false)}
          phoneCallsEnabled={Boolean(bootstrapMe?.phoneCallsEnabled)}
          dictationTranscribe={Boolean(voiceStatus?.transcribe)}
          toggleMultiview={toggleMultiview}
          screenDockActive={screenDockActive}
          showNewBotPrompt={showNewBotPrompt}
          roster={roster}
          onEmptyAreaPointerDown={
            !isMobileSidebar && !computerOpen ? bulk.handleExternalPointerDown : undefined
          }
          onResumeBot={(bot) =>
            toggleBotPaused({ id: bot.id, spaceId: bot.spaceId, paused: false })
          }
          selectMessagesRequest={selectMessagesRequest}
          onSelectMessagesHandled={handleSelectMessagesHandled}
        />
      </HelperDetailsContext>
      <ShellSidePanel
        helperPanel={helper.panel}
        sideChat={sideChatPanelProps}
        rpc={rpc}
        panel={panel}
        setPanel={setPanel}
        active={active}
        activeGroup={activeGroup}
        bots={bots}
        groups={groups}
        setBots={setBots}
        setGroups={setGroups}
        navigate={navigate}
        refreshBots={refreshBots}
        refreshGroupThread={refreshGroupThread}
        discardChatAttachments={composer.discardThreadAttachments}
        onCoversChat={rightPanel.setPanelCoversChat}
        onOverlays={rightPanel.setPanelOverlays}
        computerOpen={computerOpen}
        computerStatus={computerState.computer}
        onExpandDisk={onExpandDisk}
        vpn={vpn}
        computerUsage={computerUsage}
        computerPanel={computerPanel}
        routineList={botPanelOpen ? routineList : undefined}
        routineEditorProps={panel === "routine" ? routineEditorProps : null}
        openBot={openBot}
        onConnectModelProvider={panelCb.onConnectModelProvider}
        modelFocusRequest={modelFocusRequest}
        onClearBot={panelCb.onClearBot}
      />

      <LazyCallCard onSettings={() => openSettings("voice")} />
      <ShellModalsHost
        dialogs={dialogs}
        rpc={rpc}
        queries={queries}
        roster={roster}
        composer={composer}
        thread={thread}
        active={active}
        activeGroupId={activeGroup?.id}
        activeBotId={activeBotId.current}
        activeThreadId={shownBotThreadId(active?.id, activeSnapshot, active?.threadId)}
        alive={alive}
        navigate={navigate}
        setPanel={setPanel}
        closeMobileSidebar={() => setMobileSidebarOpen(false)}
        createBot={createBot}
        openCreatedBot={openCreatedBot}
        openBot={openBot}
        vpn={vpn}
        teamVpnChoice={teamVpnChoice}
        onCloseTeamVpnChoice={() => setTeamVpnChoice(null)}
        deleteRoutineDialogProps={deleteRoutineDialogProps}
        openSettings={openSettings}
        overlay={overlay}
        setOverlay={setOverlay}
        messagingSurfaceEnabled={messagingSurfaceEnabled}
        settingsSpace={settingsSpace}
        showSettings={settingsSpaceId === null || Boolean(settingsSpace)}
        renameSpace={renameSpace}
        removeSpace={removeSpace}
        leftSpace={leftSpace}
        user={session.data?.user}
        refetchSession={() => session.refetch({ query: { disableCookieCache: true } })}
        peerConversation={peerConversation}
        setPeerConversation={setPeerConversation}
        peerBot={view.resolveBot}
        botNames={botNames}
        bulkDialog={bulkDialog}
        setBulkDialog={setBulkDialog}
        bulk={bulk}
        pointAskActive={Boolean(pointAsk)}
        voiceTranscribe={voiceStatus ? Boolean(voiceStatus.transcribe) : undefined}
        voice={voice}
        shortcutsOpen={shortcutsOpen}
        setShortcutsOpen={setShortcutsOpen}
        composerModelPicker={chatPreferences.composerModelPicker}
        computerState={computerState}
        computerControls={computerControls}
        computerChatProps={computerChat.overlayProps}
        inGroup={inGroup}
        multiviewOpen={multiviewOpen}
        recordingSkill={recordingSkill}
        teachBusy={teachBusy}
        composerRunning={composerRunning}
        stopTeaching={stopTeaching}
        refreshActiveTeaching={refreshActiveTeaching}
        userId={userId}
        refreshThread={refreshThread}
        fleetShell={fleetShell}
      />
      <SidebarMarqueeBox rect={bulk.externalMarqueeRect} />
    </BotsSidebarLayout>
  );

  return (
    <SpaceRpcProvider spaceId={openSpaceId}>
      <DeferredBondbotUpdateProvider>
        <InboundOriginProvider value={bootstrapMe?.inboundOrigin}>
          <PagesProvider value={pages}>{shell}</PagesProvider>
        </InboundOriginProvider>
      </DeferredBondbotUpdateProvider>
    </SpaceRpcProvider>
  );
}
