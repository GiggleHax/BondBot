import { useLingui } from "@lingui/react/macro";
import type { ThreadItem } from "@rakazo/core";
import {
  answerableAskMessageIds,
  continuedSenderMessageIds,
  dismissableAskMessageIds,
  groupVoiceChats,
  memberName,
  messageAuthorName,
  otherAuthor,
  previousMessageTimes,
  separateAskAnswers,
  timeSeparatorIds,
  unreadDividerMessageId,
  voiceChatHoldsMessage,
} from "@rakazo/core";
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { ListRenderItemInfo } from "react-native";
import { StyleSheet, View } from "react-native";
import type { MobileBot, MobileMessage, MobileSnapshot } from "../../lib/api/mobile-types";
import { callClock } from "../../lib/calls/call-session";
import { useUiLocale } from "../../lib/i18n/i18n";
import type { UserBubble } from "../../lib/messages/user-bubble";
import { threadHeaderFloats } from "../../lib/thread/scroll/thread-edges";
import { previewMessageText } from "../../lib/thread/thread-message-text";
import type { useThreadTranscript } from "../../lib/thread/thread-transcript";
import { VoiceChatCard } from "../calls/VoiceChatCard";
import { hasSenderLabelContent } from "./message-bubble";
import type { MessageRowActions } from "./message-row";
import { MessageRow } from "./message-row";
import { TimeSeparator } from "./time-separator";
import { UnreadDivider } from "./unread-divider";

const rowStyles = StyleSheet.create({
  row: { marginTop: 12, width: "100%" },
});

function retainSet<T>(previous: ReadonlySet<T>, next: ReadonlySet<T>): ReadonlySet<T> {
  if (previous.size !== next.size) return next;
  for (const item of next) {
    if (!previous.has(item)) return next;
  }
  return previous;
}

function retainMap<K, V>(
  previous: ReadonlyMap<K, V>,
  next: Map<K, V>,
  sameValue: (a: V, b: V) => boolean = Object.is,
): ReadonlyMap<K, V> {
  if (previous.size !== next.size) return next;
  for (const [key, value] of next) {
    if (!previous.has(key) || !sameValue(previous.get(key)!, value)) return next;
  }
  return previous;
}

function threadItemKey(item: ThreadItem<MobileMessage>): string {
  return item.kind === "voiceChat" ? item.key : item.message.id;
}

function retainThreadItem(
  previous: ThreadItem<MobileMessage> | undefined,
  next: ThreadItem<MobileMessage>,
): ThreadItem<MobileMessage> {
  if (!previous || previous.kind !== next.kind) return next;
  if (previous.kind === "message" && next.kind === "message") {
    return previous.message === next.message ? previous : next;
  }
  if (
    previous.kind === "voiceChat" &&
    next.kind === "voiceChat" &&
    previous.key === next.key &&
    previous.messages.length === next.messages.length &&
    previous.messages.every((message, index) => message === next.messages[index])
  ) {
    return previous;
  }
  return next;
}

/** Stable row actions that call the latest screen actions, so settled rows don't re-render. */
export function useLatestRowActions(current: MessageRowActions): MessageRowActions {
  const canOpenReplies = Boolean(current.viewReplies);
  const rowActionsRef = useRef(current);
  useLayoutEffect(() => {
    rowActionsRef.current = current;
  });
  return useMemo<MessageRowActions>(
    () => ({
      helperToggle: (measure, toggle, opening) =>
        rowActionsRef.current.helperToggle(measure, toggle, opening),
      reply: (message) => rowActionsRef.current.reply(message),
      quote: (message) => rowActionsRef.current.quote(message),
      select: (text) => rowActionsRef.current.select(text),
      startSelection: (message) => rowActionsRef.current.startSelection(message),
      toggleSelection: (message) => rowActionsRef.current.toggleSelection(message),
      speak: (message) => rowActionsRef.current.speak(message),
      react: (message, reaction) => rowActionsRef.current.react(message, reaction),
      markUnread: (message) => rowActionsRef.current.markUnread(message),
      setPin: (pin) => rowActionsRef.current.setPin(pin),
      sharePage: (id, hasChart) => rowActionsRef.current.sharePage(id, hasChart),
      skipImage: (input) => rowActionsRef.current.skipImage(input),
      answer: (message, answer, fields, dismiss, remember) =>
        rowActionsRef.current.answer(message, answer, fields, dismiss, remember),
      openBot: (id, name) => rowActionsRef.current.openBot(id, name),
      openComputer: (id, name) => rowActionsRef.current.openComputer(id, name),
      previewFile: (artifactId) => rowActionsRef.current.previewFile(artifactId),
      previewImage: (target, gallery, messageId) =>
        rowActionsRef.current.previewImage(target, gallery, messageId),
      viewReplies: canOpenReplies ? (id) => rowActionsRef.current.viewReplies?.(id) : undefined,
      jump: (id) => rowActionsRef.current.jump(id),
      dismissChoice: (id, question) => rowActionsRef.current.dismissChoice(id, question),
      openPeerChat: (peer) => rowActionsRef.current.openPeerChat(peer),
      layout: (id, y, index) => rowActionsRef.current.layout(id, y, index),
    }),
    [canOpenReplies],
  );
}

/** Renders the chat's message rows and voice call cards for the live list and pinned pages. */
export function useThreadRows({
  receipts,
  snap,
  userId,
  transcript,
  rowActions,
  pinnedIds,
  botId,
  groupId,
  sideThreadId,
  inGroup,
  readOnly,
  onCall,
  displayName,
  mentionBots,
  currentBot,
  currentBotStatus,
  userBubble,
  columnWidth,
  readSeq,
  markedUnreadMessageId,
  highlightedMessageId,
  selectedIds,
}: {
  receipts?: ReadonlyMap<string, React.ReactNode[]>;
  snap: MobileSnapshot | null;
  userId: string;
  transcript: ReturnType<typeof useThreadTranscript>;
  rowActions: MessageRowActions;
  pinnedIds?: ReadonlySet<string>;
  botId?: string;
  groupId?: string;
  sideThreadId?: string;
  inGroup: boolean;
  readOnly: boolean;
  onCall: boolean;
  displayName?: string;
  mentionBots: MobileBot[];
  currentBot?: MobileBot;
  currentBotStatus?: string;
  userBubble?: UserBubble;
  columnWidth: number;
  /** What the user had read up to when this visit began. */
  readSeq: number | null;
  markedUnreadMessageId?: string;
  highlightedMessageId: string | null;
  /** The messages chosen to copy together; null while not choosing. */
  selectedIds: ReadonlySet<string> | null;
}) {
  const { t } = useLingui();
  const locale = useUiLocale();
  const {
    showBotSenderName,
    reactionView,
    exchanges,
    settled,
    settledVisibleMessages,
    visibleStreamingTail,
    visibleMessages,
  } = transcript;
  // Streaming `progress:` messages never hold answered-ask pairs, so settled answers stay referentially stable at 60Hz.
  const separateAnswers = useMemo(
    () => separateAskAnswers(settledVisibleMessages),
    [settledVisibleMessages],
  );
  const prevAnswerableAskIds = useRef<ReadonlySet<string>>(new Set());
  const answerableAskIds = useMemo(() => {
    const next = retainSet(prevAnswerableAskIds.current, answerableAskMessageIds(snap, userId));
    prevAnswerableAskIds.current = next;
    return next;
  }, [snap, userId]);
  const prevDismissableAskIds = useRef<ReadonlySet<string>>(new Set());
  const dismissableAskIds = useMemo(() => {
    const next = retainSet(prevDismissableAskIds.current, dismissableAskMessageIds(snap, userId));
    prevDismissableAskIds.current = next;
    return next;
  }, [snap, userId]);
  const prevSeparatorIds = useRef<ReadonlySet<string>>(new Set());
  const separatorIds = useMemo(() => {
    const next = retainSet(prevSeparatorIds.current, timeSeparatorIds(visibleMessages));
    prevSeparatorIds.current = next;
    return next;
  }, [visibleMessages]);
  const prevPreviousAtById = useRef<ReadonlyMap<string, string>>(new Map());
  const previousAtById = useMemo(() => {
    const next = retainMap(prevPreviousAtById.current, previousMessageTimes(visibleMessages));
    prevPreviousAtById.current = next;
    return next;
  }, [visibleMessages]);
  const unreadDividerId = useMemo(
    () => unreadDividerMessageId(visibleMessages, readSeq, snap?.olderCursor ?? null, userId),
    [visibleMessages, readSeq, snap?.olderCursor, userId],
  );
  const prevSettledItemsRef = useRef<Map<string, ThreadItem<MobileMessage>>>(new Map());
  // Group settled voice calls only when the settled prefix changes; streaming tokens append in O(1).
  const settledItems = useMemo(() => {
    const rawItems = groupVoiceChats(settledVisibleMessages);
    const nextMap = new Map<string, ThreadItem<MobileMessage>>();
    const retained = rawItems.map((item) => {
      const key = threadItemKey(item);
      const kept = retainThreadItem(prevSettledItemsRef.current.get(key), item);
      nextMap.set(key, kept);
      return kept;
    });
    prevSettledItemsRef.current = nextMap;
    return retained;
  }, [settledVisibleMessages]);
  const prevContinuedSenderIds = useRef<ReadonlySet<string>>(new Set());
  // Group calls in reading order, then reverse for the inverted list.
  const { liveItems, continuedSenderIds } = useMemo(() => {
    const retainedItems = visibleStreamingTail.length
      ? [
          ...settledItems,
          ...visibleStreamingTail.map(
            (message): ThreadItem<MobileMessage> => ({
              kind: "message",
              message,
            }),
          ),
        ]
      : settledItems;
    const nextContinued = retainSet(
      prevContinuedSenderIds.current,
      continuedSenderMessageIds(
        retainedItems,
        separatorIds,
        unreadDividerId,
        hasSenderLabelContent,
      ),
    );
    prevContinuedSenderIds.current = nextContinued;
    return { liveItems: [...retainedItems].reverse(), continuedSenderIds: nextContinued };
  }, [settledItems, visibleStreamingTail, separatorIds, unreadDividerId]);
  const prevReplyParentsById = useRef<ReadonlyMap<string, MobileMessage>>(new Map());
  // Reply targets are always settled messages; only the replied-to ones can change a row.
  const messagesById = useMemo(() => {
    const needed = new Set<string>();
    for (const message of visibleMessages) {
      if (message.replyToMessageId) needed.add(message.replyToMessageId);
    }
    const next = new Map<string, MobileMessage>();
    if (needed.size > 0) {
      for (const message of settled) {
        if (needed.has(message.id)) next.set(message.id, message);
      }
    }
    const retained = retainMap(prevReplyParentsById.current, next);
    prevReplyParentsById.current = retained;
    return retained;
  }, [visibleMessages, settled]);

  const membersKey = useMemo(
    () =>
      snap?.members
        ?.map(
          (member) => `${member.botId}:${member.name}:${member.color}:${member.avatarSet ?? ""}`,
        )
        .join("|") ?? "",
    [snap?.members],
  );
  const prevMembersRef = useRef<{ key: string; value: MobileSnapshot["members"] }>({
    key: "",
    value: undefined,
  });
  const stableMembers = useMemo(() => {
    if (snap?.members === undefined) {
      prevMembersRef.current = { key: "", value: undefined };
      return undefined;
    }
    if (prevMembersRef.current.key === membersKey && prevMembersRef.current.value !== undefined) {
      return prevMembersRef.current.value;
    }
    prevMembersRef.current = { key: membersKey, value: snap.members };
    return snap.members;
  }, [membersKey, snap?.members]);

  const activeRunsKey = useMemo(
    () =>
      snap?.activeRuns?.map((run) => `${run.id}:${run.botId ?? ""}:${run.status}`).join("|") ?? "",
    [snap?.activeRuns],
  );
  const prevActiveRunsRef = useRef<{ key: string; value: MobileSnapshot["activeRuns"] }>({
    key: "",
    value: undefined,
  });
  const stableActiveRuns = useMemo(() => {
    if (snap?.activeRuns === undefined) {
      prevActiveRunsRef.current = { key: "", value: undefined };
      return undefined;
    }
    if (
      prevActiveRunsRef.current.key === activeRunsKey &&
      prevActiveRunsRef.current.value !== undefined
    ) {
      return prevActiveRunsRef.current.value;
    }
    prevActiveRunsRef.current = { key: activeRunsKey, value: snap.activeRuns };
    return snap.activeRuns;
  }, [activeRunsKey, snap?.activeRuns]);
  const snapRunId = snap?.run?.id;
  const snapRunBotId = snap?.run?.botId;
  const snapRunStatus = snap?.run?.status;

  const firstVisibleMessageId = visibleMessages[0]?.id;
  const renderMessageRow = useCallback(
    (message: MobileMessage, options?: { enableJump?: boolean; index?: number }) => {
      const parent = message.replyToMessageId
        ? messagesById.get(message.replyToMessageId)
        : undefined;
      const replyAuthor = messageAuthorName(
        {
          role: message.replyPreview?.role ?? parent?.role,
          botId: message.replyPreview?.botId ?? parent?.botId,
          author: message.replyPreview?.author ?? parent?.author,
        },
        userId,
        (replyBotId) =>
          memberName(stableMembers, replyBotId) ??
          mentionBots.find((bot) => bot.id === replyBotId)?.name ??
          displayName,
        { you: t`You`, bot: t`Bot` },
      );
      const messageReactions = reactionView.reactions.get(message.id);
      const activityBotId =
        !inGroup && message.role === "bot" && message.id.startsWith("progress:")
          ? (message.botId ?? botId)
          : undefined;
      const activityBot = activityBotId
        ? (stableMembers?.find((member) => member.botId === activityBotId) ??
          (currentBot?.id === activityBotId ? currentBot : undefined))
        : undefined;
      const activityStatus = activityBotId
        ? (stableActiveRuns?.find((run) => run.botId === activityBotId)?.status ??
          (snapRunBotId === activityBotId ? snapRunStatus : currentBotStatus))
        : undefined;
      const waitingForUser =
        (message.runId != null &&
          snapRunId === message.runId &&
          (snapRunStatus === "waiting_input" || snapRunStatus === "waiting_takeover")) ||
        Boolean(
          stableActiveRuns?.some(
            (run) =>
              run.id === message.runId &&
              (run.status === "waiting_input" || run.status === "waiting_takeover"),
          ),
        );
      const row = (
        <MessageRow
          key={message.id}
          message={message}
          separateAnswers={separateAnswers.get(message.id)}
          actions={rowActions}
          botId={botId}
          bubbleBotId={botId ?? stableMembers?.[0]?.botId ?? ""}
          groupId={groupId}
          sideThreadId={sideThreadId}
          botName={displayName}
          hideSenderLabel={!options?.enableJump && continuedSenderIds.has(message.id)}
          showBotSenderName={showBotSenderName}
          bots={mentionBots}
          members={stableMembers}
          readOnly={readOnly}
          canSkipImage={Boolean(userId && message.author?.id === userId)}
          onCall={onCall}
          canAnswer={!readOnly && answerableAskIds.has(message.id)}
          canDismiss={dismissableAskIds.has(message.id)}
          highlighted={highlightedMessageId === message.id}
          separator={separatorIds.has(message.id)}
          previousAt={previousAtById.get(message.id)}
          headerAdjacent={threadHeaderFloats() && message.id === firstVisibleMessageId}
          unreadDivider={message.id === unreadDividerId}
          markedUnread={message.id === markedUnreadMessageId}
          pinned={pinnedIds?.has(message.id)}
          authorName={
            message.role === "user" ? otherAuthor(message.author, userId)?.name : undefined
          }
          replyAuthor={replyAuthor}
          replyFallbackText={parent ? previewMessageText(parent) : undefined}
          waitingForUser={waitingForUser}
          messageReactions={messageReactions}
          mentions={reactionView.mentions.get(message.id)}
          peerExchange={exchanges.lines.get(message.id)}
          activityBotId={activityBotId}
          activityColor={activityBot?.color}
          activityAvatarSet={activityBot?.avatarSet}
          activityStatus={activityStatus}
          userBubble={userBubble}
          inGroup={inGroup}
          columnWidth={columnWidth}
          enableJump={options?.enableJump ?? false}
          index={options?.index ?? 0}
          selecting={selectedIds !== null}
          selected={selectedIds?.has(message.id) ?? false}
        />
      );
      const links = receipts?.get(message.id);
      if (!links) return row;
      // Pinned rows measure their offset relative to the scroll content.
      if (options?.enableJump)
        return (
          <Fragment key={message.id}>
            {row}
            {links}
          </Fragment>
        );
      // Only the inverted list needs a wrapper to keep links below the message.
      return (
        <View key={message.id} collapsable={false}>
          {row}
          {links}
        </View>
      );
    },
    [
      receipts,
      messagesById,
      separateAnswers,
      continuedSenderIds,
      showBotSenderName,
      stableMembers,
      stableActiveRuns,
      snapRunId,
      snapRunBotId,
      snapRunStatus,
      mentionBots,
      displayName,
      reactionView.reactions,
      reactionView.mentions,
      exchanges.lines,
      inGroup,
      botId,
      groupId,
      sideThreadId,
      currentBot,
      currentBotStatus,
      userBubble,
      rowActions,
      readOnly,
      onCall,
      answerableAskIds,
      dismissableAskIds,
      highlightedMessageId,
      selectedIds,
      separatorIds,
      previousAtById,
      firstVisibleMessageId,
      unreadDividerId,
      markedUnreadMessageId,
      pinnedIds,
      columnWidth,
      userId,
      t,
      locale,
    ],
  );

  // Kept pure (no ref mutation during render) and referentially stable across streaming tokens
  // because all per-message lookup maps and run/member inputs above are retained across chunks.
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<ThreadItem<MobileMessage>>) =>
      item.kind === "voiceChat" ? (
        <View
          style={[
            rowStyles.row,
            threadHeaderFloats() && item.messages[0]?.id === firstVisibleMessageId
              ? { marginTop: 0 }
              : undefined,
          ]}
        >
          {item.messages[0] && separatorIds.has(item.messages[0].id) ? (
            <TimeSeparator createdAt={item.messages[0].createdAt} />
          ) : null}
          {voiceChatHoldsMessage(item, unreadDividerId) ? (
            <UnreadDivider
              afterSeparator={Boolean(item.messages[0] && separatorIds.has(item.messages[0].id))}
            />
          ) : null}
          <VoiceChatCard
            callClock={callClock}
            group={item}
            selectedIds={selectedIds}
            onToggleSelection={rowActions.toggleSelection}
            onStartSelection={rowActions.startSelection}
          />
        </View>
      ) : (
        renderMessageRow(item.message)
      ),
    [
      firstVisibleMessageId,
      renderMessageRow,
      rowActions.startSelection,
      rowActions.toggleSelection,
      selectedIds,
      separatorIds,
      unreadDividerId,
    ],
  );

  // Only cross-row inputs that affect already-settled rows invalidate FlatList cells.
  const listExtraData = useMemo(
    () => ({
      receipts,
      continuedSenderIds,
      showBotSenderName,
      membersKey,
      activeRunsKey,
      runId: snapRunId,
      runBotId: snapRunBotId,
      runStatus: snapRunStatus,
      mentionBots,
      displayName,
      reactions: reactionView.reactions,
      mentions: reactionView.mentions,
      exchangeLines: exchanges.lines,
      inGroup,
      botId,
      groupId,
      sideThreadId,
      currentBot,
      currentBotStatus,
      userBubble,
      rowActions,
      readOnly,
      onCall,
      answerableAskIds,
      dismissableAskIds,
      highlightedMessageId,
      selectedIds,
      separatorIds,
      firstVisibleMessageId,
      unreadDividerId,
      markedUnreadMessageId,
      pinnedIds,
      columnWidth,
      userId,
      locale,
    }),
    [
      receipts,
      continuedSenderIds,
      showBotSenderName,
      membersKey,
      activeRunsKey,
      snapRunId,
      snapRunBotId,
      snapRunStatus,
      mentionBots,
      displayName,
      reactionView.reactions,
      reactionView.mentions,
      exchanges.lines,
      inGroup,
      botId,
      groupId,
      sideThreadId,
      currentBot,
      currentBotStatus,
      userBubble,
      rowActions,
      readOnly,
      onCall,
      answerableAskIds,
      dismissableAskIds,
      highlightedMessageId,
      selectedIds,
      separatorIds,
      firstVisibleMessageId,
      unreadDividerId,
      markedUnreadMessageId,
      pinnedIds,
      columnWidth,
      userId,
      locale,
    ],
  );

  return { liveItems, renderMessageRow, renderItem, listExtraData };
}
