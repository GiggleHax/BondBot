import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type {
  CardAnswer,
  ComputerReleaseReason,
  LoginFieldInput,
  MessageReaction,
  ThreadMessage,
} from "@rakazo/contracts";
import type { ChildBotBlock, FoldedTranscript } from "@rakazo/core";
import {
  continuedSenderMessageIds,
  expandPeerReplies,
  groupVoiceChats,
  isComposingProgress,
  isOwnMessage,
  isPeerReceiptBlocks,
  liveActivityLine,
  peerExchangeLines,
  previousMessageTimes,
  projectBotMentions,
  projectMessageReactions,
  separateAskAnswers,
  timeSeparatorIds,
  unreadDividerMessageId,
  voiceChatHoldsMessage,
} from "@rakazo/core";
import { modelRetryLabel } from "@rakazo/i18n/run-error";
import { workingFallback } from "@rakazo/i18n/working-label";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { Button, Spinner } from "@rakazo/ui-web";
import { Check, Reply, Trash2, X } from "lucide-react";
import type { CSSProperties, RefObject } from "react";
import {
  Fragment,
  memo,
  startTransition,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActiveBotGlyph } from "../../../components/ai/CollaborationMarker";
import { LazyVoiceChatCard } from "../../../components/call/LazyVoiceChatCard";
import {
  hasWork,
  replyUnderway,
  workOf,
} from "../../../components/messages/work-timeline/work-steps";
import { PendingOutbox } from "../../../components/PendingOutbox";
import { PendingVoiceNotes } from "../../../components/PendingVoiceNotes";
import {
  isDetachedRange,
  lastSelectedText,
  quoteDraftForSelection,
} from "../../../lib/chat/quote-selection";
import { messageHasVisibleBlocks } from "../../../lib/chat/tool-activity-view";
import { TRANSCRIPT_CONTENT_PADDING } from "../../../lib/chat/transcript-layout";
import {
  firstReplyRow,
  firstVisibleTranscriptRow,
  replyStartScrollTop,
  transcriptIsNearEnd,
  transcriptMovedDown,
} from "../../../lib/chat/transcript-scroll";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { projectPageCards } from "../../../lib/pages/page-cards";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { reasoningPreference } from "../../../lib/reasoning-preference";
import { useEventListener } from "../../../lib/use-event-listener";
import type { ImportSetupTarget } from "../bots/import-setup-card";
import { PointPanelContext } from "../point-ask/point-panel-context";
import { isEditableTarget } from "../shell-shortcuts";
import { TimeSeparator, UnreadDivider } from "./chat-context";
import { helperRowKey } from "./helper-details";
import type { GalleryImage } from "./image-gallery";
import { galleryImageKey, ImageGalleryProvider } from "./image-gallery";
import { JumpToLatest, useUnseenReplies } from "./jump/JumpToLatest";
import { isHandoff, messageFrame } from "./message-frame";
import { MessageReactionChips } from "./message-reaction-chips";
import { MessageView } from "./message-view";
import { OwnSenderLabel } from "./own-sender-label";
import { QuoteSelectionButton } from "./quote-selection-button";
import { useLiveArrivals } from "./use-live-arrivals";
import { useReplyAnnouncement } from "./use-reply-announcement";
import { useReplySwipe } from "./use-reply-swipe";
import { useRowKeys } from "./use-row-keys";

/** Bubbles stop at a readable line length, which widens only with the chat column. */
export function bubbleFrameWidth(role: ThreadMessage["role"]) {
  return role === "user"
    ? "max-w-[min(84%,calc(100%_-_8rem),max(39rem,65%))] [@media(hover:none)]:max-w-[min(84%,max(39rem,65%))]"
    : "max-w-[min(88%,calc(100%_-_8rem),max(39rem,65%))] [@media(hover:none)]:max-w-[min(88%,max(39rem,65%))]";
}

/** Rows drawn in the frame a chat opens; the rest mount right after without blocking input. */
const FIRST_FRAME_ROWS = 20;
/** Cap mounted DOM rows in long transcripts so Multiview tiles never mount thousands of nodes at once. */
const WINDOW_INITIAL_ROWS = 80;
const WINDOW_EXPAND_STEP = 80;
const PAGE_PREVIEW_SCROLL = "[data-page-preview-scroll]";

export const Transcript = memo(function Transcript({
  scrollRef,
  floatingHeader = false,
  scrollRequest,
  onScrollRequestHandled,
  followRequest,
  artifactTarget,
  transcript,
  meId,
  showToolActivity,
  olderCursor,
  unreadAfterSeq,
  loadingOlder,
  answerableAskIds,
  dismissableAskIds,
  running,
  workingBots,
  workingRoutine,
  userBubble,
  botBubble,
  onCallBack,
  onLoadOlder,
  onLoadNewer,
  onShowLatest,
  onOpenBot,
  onAnswer,
  onReply,
  onMarkUnread,
  markedUnreadMessageId,
  onQuote,
  onQuoteShortcutChange,
  onReact,
  onJumpToMessage,
  sideChats,
  onOpenPeerMessages,
  memberName,
  mentionTargets,
  peerBot,
  onRefresh,
  onBotChanged,
  onAddRoutine,
  voiceReady,
  speakingMessageId,
  callHoldsSpeaker,
  onSpeak,
  onOpenComputer,
  onReleaseComputer,
  onOpenImportSetup,
  onOpenAgentImport,
  onConnectModel,
  onOpenApprovalSettings,
  rpc,
  selectMode = false,
  selectedMessageIds,
  onToggleSelectMessage,
  onExitSelectMode,
  onDeleteSelectedMessages,
  onDeleteMessage,
  onDeleteFromHere,
  onEnterSelectMode,
  deletingMessages = false,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  floatingHeader?: boolean;
  scrollRequest: { messageId: string; nonce: number } | null;
  onScrollRequestHandled: () => void;
  /** Changes when you send: the view moves to the end and follows the reply. */
  followRequest: number;
  artifactTarget: ArtifactTarget;
  transcript: FoldedTranscript<ThreadMessage>;
  meId?: string;
  showToolActivity: boolean;
  olderCursor: number | null;
  /** The seq read up to when this chat opened; null when nothing was unread. */
  unreadAfterSeq: number | null;
  loadingOlder: boolean;
  answerableAskIds: Set<string>;
  dismissableAskIds: Set<string>;
  running: boolean;
  workingBots: GroupAvatarMember[];
  workingRoutine?: string;
  /** Universal or chosen colors for your own bubbles. */
  userBubble?: { background: string; foreground: string };
  /** Chosen colors for the bot's bubbles, distinct from userBubble. */
  botBubble?: { background: string; foreground: string };
  /** Calls the bot back from a missed call in the transcript. */
  onCallBack?: () => void;
  onLoadNewer?: () => Promise<void>;
  onShowLatest?: () => readonly ThreadMessage[] | undefined;
  onLoadOlder: () => void | Promise<void>;
  onOpenBot: (botId: string) => void;
  onAnswer: (
    message: ThreadMessage,
    text: CardAnswer["answer"],
    fields?: LoginFieldInput[],
    dismiss?: boolean,
    remember?: false,
  ) => Promise<void>;
  onReply: (message: ThreadMessage) => void;
  onMarkUnread?: (message: ThreadMessage) => void;
  markedUnreadMessageId?: string;
  onQuote: (message: ThreadMessage, quote: string) => void;
  onQuoteShortcutChange?: (handler: (() => boolean) | null) => void;
  onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  onJumpToMessage: (messageId: string) => void;
  sideChats?: ReadonlyMap<string, React.ReactNode[]>;
  onOpenPeerMessages: (peer: { peerBotId: string; peerBotName: string }) => void;
  mentionTargets?: React.ComponentProps<typeof MessageView>["mentionTargets"];
  memberName?: React.ComponentProps<typeof MessageView>["memberName"];
  peerBot: React.ComponentProps<typeof MessageView>["peerBot"];
  onRefresh: () => Promise<void>;
  onBotChanged: () => Promise<void>;
  onAddRoutine: (name: string, prompt: string) => void;
  voiceReady: boolean;
  speakingMessageId: string | null;
  callHoldsSpeaker: boolean;
  onSpeak: (message: ThreadMessage) => void;
  onOpenComputer: (botId?: string, takeControl?: boolean) => void;
  onReleaseComputer: (
    botId: string,
    runId: string | undefined,
    reason: ComputerReleaseReason,
  ) => Promise<void>;
  onOpenImportSetup?: (target: ImportSetupTarget) => void;
  onOpenAgentImport?: () => void;
  onConnectModel?: () => void;
  onOpenApprovalSettings?: () => void;
  rpc: ReturnType<typeof createSpaceRpc>;
  selectMode?: boolean;
  selectedMessageIds?: ReadonlySet<string>;
  onToggleSelectMessage?: (messageId: string, shiftKey: boolean, visibleOrder: string[]) => void;
  onExitSelectMode?: () => void;
  onDeleteSelectedMessages?: () => void;
  onDeleteMessage?: (message: ThreadMessage) => void;
  onDeleteFromHere?: (message: ThreadMessage) => void;
  onEnterSelectMode?: (message: ThreadMessage) => void;
  deletingMessages?: boolean;
}) {
  const { t } = useLingui();
  const replySwipe = useReplySwipe(scrollRef, onReply);
  const [nearLatest, setAtEnd] = useState(true);
  const atEnd = nearLatest && !onLoadNewer;
  const following = useRef(true);
  // The messages loaded when the reader last sent: following stops at the first reply row after them.
  const messagesBeforeReply = useRef<ReadonlySet<string> | null>(null);
  // Where a reply's start is held. Its own scroll may land near the end and must not re-follow.
  const heldAt = useRef<number | null>(null);
  const jumpScrolling = useRef(false);
  const autoScrolling = useRef(false);
  const touchScrollTop = useRef<number | null>(null);
  const lastScrollTop = useRef<number | null>(null);
  // Where the chat stood when an upward wheel started over a Page preview, until we know which
  // of the two it scrolled.
  const previewWheelTop = useRef<number | null>(null);
  // The fallback that ends a smooth jump to the latest message when no scroll reaches the end.
  const [autoScrollFallback, setAutoScrollFallback] = useState<{ ms: number } | null>(null);
  const jumpButtonRef = useRef<HTMLButtonElement>(null);
  const [expandedPeerMarkers, setExpandedPeerMarkers] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // A jump to a folded reply expands its marker; the scroll effect below then finds the row.
  useLayoutEffect(() => {
    const markerId = scrollRequest && transcript.markerOf.get(scrollRequest.messageId);
    if (!markerId) return;
    setExpandedPeerMarkers((expanded) =>
      expanded.has(markerId) ? expanded : new Set(expanded).add(markerId),
    );
  }, [scrollRequest, transcript]);
  const messages = useMemo(
    () => expandPeerReplies(transcript, expandedPeerMarkers),
    [transcript, expandedPeerMarkers],
  );
  const liveArrivals = useLiveArrivals(messages);
  const announcement = useReplyAnnouncement(
    messages,
    (message) =>
      (message.botId ? (peerBot(message.botId)?.name ?? memberName?.(message.botId)) : undefined) ??
      t`Bot`,
  );
  const messageById = useMemo(
    () => new Map(messages.map((message) => [message.id, message])),
    [messages],
  );
  // One entry per picture, in message order, so the lightbox can walk the chat's images.
  const galleryImages = useMemo(() => {
    const seen = new Set<string>();
    const images: GalleryImage[] = [];
    for (const message of messages) {
      for (const block of message.blocks) {
        if (block.kind !== "image") continue;
        const image = {
          artifactId: block.artifactId,
          name: block.name,
          mimeType: block.mimeType,
          target: artifactTarget,
          threadId: message.threadId,
          messageId: message.id,
        };
        const key = galleryImageKey(image);
        if (seen.has(key)) continue;
        seen.add(key);
        images.push(image);
      }
    }
    return images;
  }, [messages, artifactTarget]);
  const committedMentions = useRef(new Map<string, ChildBotBlock[]>());
  const mentionView = useMemo(() => {
    const view = projectBotMentions(messages);
    for (const [id, mentions] of view.mentions) {
      const previous = committedMentions.current.get(id);
      if (
        previous?.length === mentions.length &&
        mentions.every((block, index) => block === previous[index])
      ) {
        view.mentions.set(id, previous);
      }
    }
    return view;
  }, [messages]);
  const committedPages = useRef<ReturnType<typeof projectPageCards> | null>(null);
  const pageView = useMemo(() => {
    const view = projectPageCards(mentionView.visibleMessages);
    const committed = committedPages.current;
    if (!committed) return view;
    for (const [id, pages] of view.pages) {
      const previous = committed.pages.get(id);
      if (
        previous?.length === pages.length &&
        pages.every((block, index) => block === previous[index])
      ) {
        view.pages.set(id, previous);
      }
    }
    if (committed.cardsKey === view.cardsKey) view.isSuperseded = committed.isSuperseded;
    return view;
  }, [mentionView]);
  // A progress tick rebuilds these views. The jump still reads the latest folds, without a new
  // callback that would rerender every memoized message.
  const foldViews = useRef({ mentionView, pageView });
  useLayoutEffect(() => {
    foldViews.current = { mentionView, pageView };
    committedMentions.current = mentionView.mentions;
    committedPages.current = pageView;
  }, [mentionView, pageView]);
  const jumpToMessage = useCallback(
    (messageId: string) => {
      const views = foldViews.current;
      const target = views.mentionView.foldedInto.get(messageId) ?? messageId;
      onJumpToMessage(views.pageView.foldedInto.get(target) ?? target);
    },
    [onJumpToMessage],
  );
  const committedReactions = useRef(new Map<string, Map<MessageReaction, number>>());
  const reactionView = useMemo(() => {
    const view = projectMessageReactions(pageView.visibleMessages);
    for (const [id, map] of view.reactions) {
      const previous = committedReactions.current.get(id);
      if (
        previous &&
        previous.size === map.size &&
        [...map].every(([reaction, count]) => previous.get(reaction) === count)
      ) {
        view.reactions.set(id, previous);
      }
    }
    return view;
  }, [pageView]);
  const committedSeparateAnswers = useRef<ReturnType<typeof separateAskAnswers>>(new Map());
  const separateAnswers = useMemo(() => {
    const map = separateAskAnswers(reactionView.visibleMessages);
    for (const [id, set] of map) {
      const previous = committedSeparateAnswers.current.get(id);
      if (previous && previous.size === set.size && [...set].every((v) => previous.has(v))) {
        map.set(id, previous);
      }
    }
    return map;
  }, [reactionView.visibleMessages]);
  const showReasoning = reasoningPreference.use();
  // A reply made only of quotes has no blocks of its own to show.
  const shown = useCallback(
    (message: ThreadMessage) =>
      messageHasVisibleBlocks(message.blocks, showToolActivity, showReasoning) ||
      Boolean(message.replyQuotes),
    [showToolActivity, showReasoning],
  );
  const { visibleReceipts, items } = useMemo(() => {
    const visibleReceipts = reactionView.visibleMessages.filter(shown);
    const items = groupVoiceChats(reactionView.visibleMessages).filter(
      (item) => item.kind === "voiceChat" || shown(item.message),
    );
    return { visibleReceipts, items };
  }, [reactionView.visibleMessages, shown]);
  const committedExchanges = useRef(
    new Map<
      string,
      ReturnType<typeof peerExchangeLines>["lines"] extends Map<string, infer V> ? V : never
    >(),
  );
  const exchanges = useMemo(() => {
    const view = peerExchangeLines({ ...transcript, messages: visibleReceipts });
    for (const [id, line] of view.lines) {
      const previous = committedExchanges.current.get(id);
      if (
        previous &&
        previous.peerBotId === line.peerBotId &&
        previous.peerBotName === line.peerBotName &&
        previous.count === line.count
      ) {
        view.lines.set(id, previous);
      }
    }
    return view;
  }, [transcript, visibleReceipts]);
  useLayoutEffect(() => {
    committedReactions.current = reactionView.reactions;
    committedSeparateAnswers.current = separateAnswers;
    committedExchanges.current = exchanges.lines;
  }, [reactionView, separateAnswers, exchanges]);
  const inOwnRow = useCallback(
    (message: ThreadMessage) =>
      !exchanges.lineOf.has(message.id) || exchanges.lines.has(message.id),
    [exchanges],
  );
  const shownMessages = useMemo(
    () => visibleReceipts.filter(inOwnRow),
    [visibleReceipts, inOwnRow],
  );
  const pointPanel = use(PointPanelContext);
  const separatorIds = useMemo(
    () => (pointPanel ? new Set<string>() : timeSeparatorIds(shownMessages)),
    [pointPanel, shownMessages],
  );
  const previousAtById = useMemo(() => previousMessageTimes(shownMessages), [shownMessages]);
  const unreadDividerId = useMemo(
    () =>
      pointPanel ? null : unreadDividerMessageId(shownMessages, unreadAfterSeq, olderCursor, meId),
    [pointPanel, shownMessages, unreadAfterSeq, olderCursor, meId],
  );
  // Remounted per chat, so each opened chat paints its latest rows before the full history.
  const [tailOnly, setTailOnly] = useState(true);
  const [windowRows, setWindowRows] = useState(WINDOW_INITIAL_ROWS);
  const windowAnchorRef = useRef<{ id: string; offsetTop: number } | null>(null);
  const expandWindowRows = useCallback(
    (targetCount: number) => {
      const element = scrollRef.current;
      const anchor = firstVisibleTranscriptRow(element);
      const anchorId = anchor?.getAttribute("data-message-id");
      if (anchor && anchorId) {
        windowAnchorRef.current = { id: anchorId, offsetTop: anchor.offsetTop };
      }
      setWindowRows(targetCount);
    },
    [scrollRef],
  );
  useLayoutEffect(() => {
    const anchor = windowAnchorRef.current;
    if (!anchor) return;
    windowAnchorRef.current = null;
    const element = scrollRef.current;
    const row = element?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(anchor.id)}"]`);
    if (!element || !row) return;
    const delta = row.offsetTop - anchor.offsetTop;
    if (delta !== 0) {
      element.scrollTop += delta;
      lastScrollTop.current = element.scrollTop;
    }
  }, [windowRows, scrollRef]);
  useEffect(() => startTransition(() => setTailOnly(false)), []);
  // A jump needs older rows, and must keep them after it clears its request.
  if (tailOnly && scrollRequest) setTailOnly(false);
  const showTail = tailOnly && !scrollRequest;
  const exchangeItems = useMemo(
    () =>
      pointPanel
        ? items.filter((item) =>
            (item.kind === "voiceChat" ? item.messages : [item.message]).some((message) =>
              pointPanel.inExchange(message, pointPanel.since),
            ),
          )
        : items.filter((item) => item.kind === "voiceChat" || inOwnRow(item.message)),
    [items, pointPanel, inOwnRow],
  );
  // Expand the DOM window when jumping to an earlier message.
  if (scrollRequest && windowRows < exchangeItems.length) setWindowRows(exchangeItems.length);
  const effectiveRowLimit = showTail ? FIRST_FRAME_ROWS : windowRows;
  const hiddenWindowCount = Math.max(0, exchangeItems.length - effectiveRowLimit);
  const shownItems = useMemo(
    () => (hiddenWindowCount > 0 ? exchangeItems.slice(-effectiveRowLimit) : exchangeItems),
    [exchangeItems, hiddenWindowCount, effectiveRowLimit],
  );
  const visibleSelectableIds = useMemo(
    () =>
      selectMode
        ? shownItems
            .filter(
              (row): row is Extract<typeof row, { kind: "message" }> =>
                row.kind === "message" &&
                !isPeerReceiptBlocks(row.message.blocks) &&
                !row.message.id.startsWith("progress:"),
            )
            .map((row) => row.message.id)
        : [],
    [selectMode, shownItems],
  );
  const continuedSenderIds = useMemo(
    () =>
      continuedSenderMessageIds(
        shownItems,
        separatorIds,
        unreadDividerId,
        (message) => !isHandoff(message),
      ),
    [shownItems, separatorIds, unreadDividerId],
  );
  // My own messages carry no author in a solo chat, so group the consecutive ones here:
  // only the first of a run gets the "You" header.
  const { ids: ownContinuedIds, lastIsOwn } = useMemo(() => {
    const ids = new Set<string>();
    let previousOwn = false;
    for (const item of shownItems) {
      if (item.kind === "voiceChat" || isPeerReceiptBlocks(item.message.blocks)) {
        previousOwn = false;
        continue;
      }
      const own = isOwnMessage(item.message, meId);
      if (
        own &&
        previousOwn &&
        !separatorIds.has(item.message.id) &&
        item.message.id !== unreadDividerId
      ) {
        ids.add(item.message.id);
      }
      previousOwn = own;
    }
    return { ids, lastIsOwn: previousOwn };
  }, [shownItems, meId, separatorIds, unreadDividerId]);
  const rowKey = useRowKeys(messages);
  // A bot whose steps are on show needs no second line saying that it works.
  const idleBots = useMemo(() => {
    const shownWorking = new Set(
      messages
        .filter(
          (message) =>
            showToolActivity &&
            message.id.startsWith("progress:") &&
            workOf(message.blocks, showReasoning),
        )
        .map((message) => message.botId),
    );
    return shownWorking.size > 0
      ? workingBots.filter((bot) => !shownWorking.has(bot.botId))
      : workingBots;
  }, [messages, showToolActivity, showReasoning, workingBots]);
  const activity = liveActivityLine(messages);
  const retrying = activity?.modelRetry;
  const activityLine = modelRetryLabel(activity) ?? (activity?.text.trim() || undefined);
  const workingLabel = activityLine ?? workingFallback(messages, workingRoutine);
  const [quoteDraft, setQuoteDraft] = useState<{
    message: ThreadMessage;
    text: string;
    range: Range;
    /** The range's text when armed: a rewrite that removes one endpoint moves it without collapsing. */
    rangeText: string;
  } | null>(null);
  const selectingWithMouse = useRef(false);
  const applyQuote = useCallback(() => {
    const selection = window.getSelection();
    if (
      !quoteDraft ||
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount !== 1 ||
      isDetachedRange(quoteDraft.range) ||
      quoteDraft.range.toString() !== quoteDraft.rangeText
    ) {
      return false;
    }
    const range = selection.getRangeAt(0);
    if (
      range.compareBoundaryPoints(Range.START_TO_START, quoteDraft.range) !== 0 ||
      range.compareBoundaryPoints(Range.END_TO_END, quoteDraft.range) !== 0
    ) {
      return false;
    }
    // Clear the selection first: onQuote focuses the composer, and clearing afterwards drops its caret.
    selection.removeAllRanges();
    onQuote(quoteDraft.message, quoteDraft.text);
    setQuoteDraft(null);
    return true;
  }, [onQuote, quoteDraft]);
  useLayoutEffect(() => {
    onQuoteShortcutChange?.(
      quoteDraft ? () => !isEditableTarget(document.activeElement) && applyQuote() : null,
    );
    return () => onQuoteShortcutChange?.(null);
  }, [onQuoteShortcutChange, applyQuote, quoteDraft]);

  // A streaming edit can replace the selected nodes without firing selectionchange: replacing
  // both endpoints collapses the range, replacing one moves it; the pill must not keep its
  // stale placement either way.
  useLayoutEffect(() => {
    setQuoteDraft((prev) =>
      prev && (isDetachedRange(prev.range) || prev.range.toString() !== prev.rangeText)
        ? null
        : prev,
    );
  }, [messages]);

  const evaluateSelection = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) {
      setQuoteDraft(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const contentOf = (node: Node) =>
      (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
        "[data-quote-message-id]",
      ) ?? null;
    const startContent = contentOf(range.startContainer);
    const endContent = contentOf(lastSelectedText(range));
    // selection.toString() serializes the whole range (a Ctrl+A transcript is
    // unbounded), so it only runs once both endpoints sit in one message.
    const draft = quoteDraftForSelection(
      {
        startContent,
        endContent,
        text: startContent && startContent === endContent ? selection.toString() : "",
      },
      messageById,
    );
    setQuoteDraft((prev) => {
      if (!draft) return null;
      // Repeat firings for an unchanged selection reuse the draft so the
      // transcript isn't re-rendered by every unrelated selection event. A
      // moved selection (e.g. keyboard-selecting a second occurrence of the
      // same text) must carry its new Range — the pill anchors to it.
      if (
        prev &&
        prev.message === draft.message &&
        prev.text === draft.text &&
        prev.range.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
        prev.range.compareBoundaryPoints(Range.END_TO_END, range) === 0
      ) {
        return prev;
      }
      return { ...draft, range, rangeText: range.toString() };
    });
  }, [messageById]);

  // A click, selection or small nudge that ends near the end leaves the reader at the
  // latest message, so new messages keep following; scrolling away beyond it does not.
  const followIfNearEnd = useCallback(() => {
    const element = scrollRef.current;
    if (
      element &&
      !onLoadNewer &&
      !jumpScrolling.current &&
      !isHeld(element, heldAt.current) &&
      transcriptIsNearEnd(element)
    ) {
      following.current = true;
    }
  }, [scrollRef, onLoadNewer]);

  // Keyboard and assistive-tech selections never reach a mouseup, so the pill
  // lifecycle listens on selectionchange; the mouse flag keeps it hidden while
  // a drag is still in flight.
  useEventListener(
    document,
    "mousedown",
    (event) => {
      selectingWithMouse.current = true;
      if ((event.target as Element | null)?.closest?.("[data-quote-selection]")) return;
      setQuoteDraft(null);
    },
    true,
  );
  useEventListener(
    document,
    "mouseup",
    () => {
      selectingWithMouse.current = false;
      // Clicks and selection drags end here even when released over the composer.
      followIfNearEnd();
      evaluateSelection();
    },
    true,
  );
  useEventListener(document, "selectionchange", () => {
    if (!selectingWithMouse.current) evaluateSelection();
  });
  // On window, so a handler on document (the phone drawer closing) consumes the key first.
  useEventListener(window, "keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) setQuoteDraft(null);
  });
  // A drag that ends outside the window never fires document mouseup; reset
  // the flag on blur so keyboard selections keep working afterwards.
  useEventListener(window, "blur", () => {
    selectingWithMouse.current = false;
  });
  const snapToEnd = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    previewWheelTop.current = null;
    following.current = true;
    autoScrolling.current = false;
    setAtEnd(true);
    element.scrollTo({ top: element.scrollHeight, behavior: "auto" });
  }, [scrollRef]);

  const jumpToLatest = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    onShowLatest?.();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    previewWheelTop.current = null;
    following.current = true;
    messagesBeforeReply.current = null;
    heldAt.current = null;
    autoScrolling.current = !reducedMotion;
    setAtEnd(true);
    element.scrollTo({
      top: element.scrollHeight,
      behavior: reducedMotion ? "auto" : "smooth",
    });
    // Fallback only: onScroll clears autoScrolling once near-end is reached.
    setAutoScrollFallback({ ms: reducedMotion ? 0 : 2_000 });
  }, [scrollRef, onShowLatest]);
  useTimeout(
    () => {
      autoScrolling.current = false;
    },
    autoScrollFallback?.ms ?? null,
    autoScrollFallback,
  );

  const scrolledJump = useRef<number | null>(null);
  const [jumpScroll, setJumpScroll] = useState<number | null>(null);
  const endJumpScroll = useCallback(() => {
    jumpScrolling.current = false;
    setJumpScroll(null);
  }, []);
  useTimeout(endJumpScroll, jumpScroll === null ? null : 2_000, jumpScroll);
  // A jump scroll must win over follow-the-tail: unfollow inside the commit
  // that mounts the row so a live commit cannot cancel the animation, keep
  // retrying while the pinned window is still rendering, and suppress the
  // near-end follow re-arm only for the jump's own scroll events — scrollend
  // (or user input interrupting it, which also fires scrollend) ends the
  // suppression, with the timeout as fallback when no scroll happens.
  const scrollToRequestedMessage = useCallback(() => {
    if (!scrollRequest || scrolledJump.current === scrollRequest.nonce) return;
    const element = scrollRef.current;
    const row = element?.querySelector(
      `[data-message-id="${CSS.escape(exchanges.lineOf.get(scrollRequest.messageId) ?? scrollRequest.messageId)}"]`,
    );
    if (!element || !row) return;
    scrolledJump.current = scrollRequest.nonce;
    previewWheelTop.current = null;
    following.current = false;
    messagesBeforeReply.current = null;
    autoScrolling.current = false;
    jumpScrolling.current = true;
    setJumpScroll(scrollRequest.nonce);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Streaming layout updates can interrupt a smooth jump before it reaches the row.
    row.scrollIntoView({ behavior: "auto", block: "center" });
    row.animate(
      reducedMotion
        ? [{ backgroundColor: "var(--muted)" }, { backgroundColor: "var(--muted)" }]
        : [
            { backgroundColor: "transparent" },
            { backgroundColor: "var(--muted)" },
            { backgroundColor: "transparent" },
          ],
      { duration: 1200 },
    );
    onScrollRequestHandled();
  }, [scrollRequest, scrollRef, onScrollRequestHandled, exchanges.lineOf]);
  useLayoutEffect(scrollToRequestedMessage, [messages, scrollToRequestedMessage]);

  const pageNearEnd = useCallback(() => {
    const element = scrollRef.current;
    if (!element || !onLoadNewer || jumpScrolling.current || scrollRequest) return;
    if (element.scrollHeight - element.scrollTop < 2 * element.clientHeight) {
      following.current = false;
      void onLoadNewer();
    }
  }, [scrollRef, onLoadNewer, scrollRequest]);
  useEffect(() => {
    if (jumpScroll === null) pageNearEnd();
  }, [jumpScroll, pageNearEnd]);

  const followedRequest = useRef(followRequest);
  useLayoutEffect(() => {
    if (followedRequest.current === followRequest) return;
    followedRequest.current = followRequest;
    const before = onShowLatest?.() ?? messages;
    messagesBeforeReply.current = new Set(before.map((message) => message.id));
    heldAt.current = null;
    snapToEnd();
  }, [followRequest, messages, snapToEnd, onShowLatest]);

  const scrollPaddingTopRef = useRef<{
    element: HTMLDivElement;
    width: number;
    value: number;
  } | null>(null);
  const follow = useCallback(() => {
    const element = scrollRef.current;
    const working = messages.findLast(
      (message) =>
        message.id.startsWith("progress:") &&
        showToolActivity &&
        workOf(message.blocks, true) &&
        !replyUnderway(message.blocks),
    );
    // The newest step is at the end, so that is what to follow; its reply is held by its own top.
    if (working && following.current) {
      if (messagesBeforeReply.current)
        messagesBeforeReply.current = new Set(
          messages.filter((message) => message !== working).map((message) => message.id),
        );
      snapToEnd();
      return;
    }
    const replyRow =
      element && following.current
        ? firstReplyRow(element, messages, messagesBeforeReply.current)
        : null;
    let scrollPaddingTop = 0;
    if (element && replyRow) {
      const width = element.clientWidth;
      if (
        scrollPaddingTopRef.current?.element === element &&
        scrollPaddingTopRef.current.width === width
      ) {
        scrollPaddingTop = scrollPaddingTopRef.current.value;
      } else {
        scrollPaddingTop = Number.parseFloat(getComputedStyle(element).scrollPaddingTop) || 0;
        scrollPaddingTopRef.current = { element, width, value: scrollPaddingTop };
      }
    }
    const replyTop =
      element && replyRow ? replyStartScrollTop(element, replyRow, scrollPaddingTop) : null;
    if (element && replyTop !== null) {
      // The reply no longer fits: hold its first line at the top and let the reader scroll on.
      following.current = false;
      messagesBeforeReply.current = null;
      autoScrolling.current = false;
      setAtEnd(false);
      element.scrollTo({ top: replyTop, behavior: "auto" });
      heldAt.current = element.scrollTop;
    } else if (following.current) {
      snapToEnd();
      // A finished reply that fit leaves later messages to follow to the end as before.
      if (replyRow && !running) messagesBeforeReply.current = null;
    }
    // Content can grow below a reader who is not following without any scroll event.
    else if (element) {
      setAtEnd(transcriptIsNearEnd(element) && !isHeld(element, heldAt.current));
    }
  }, [messages, running, scrollRef, showToolActivity, snapToEnd]);
  useLayoutEffect(follow, [follow, showTail]);

  // The newest row also grows between messages: thinking types out and a step opens.
  const followRef = useRef(follow);
  followRef.current = follow;
  const lastRowId = messages.at(-1)?.id;
  useEffect(() => {
    const row = lastRowId
      ? scrollRef.current?.querySelector(`[data-message-id="${CSS.escape(lastRowId)}"]`)
      : null;
    if (!row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current) followRef.current();
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [lastRowId, scrollRef]);

  useLayoutEffect(() => {
    const button = jumpButtonRef.current;
    if (atEnd && button && document.activeElement === button) {
      button.blur();
    }
  }, [atEnd]);

  const { unseen, markSeen } = useUnseenReplies(visibleReceipts, atEnd, scrollRef, jumpButtonRef);

  const loadOlder = useCallback(() => {
    const wasFollowing = following.current;
    // Prepend must not race the messages-driven snap-to-end follow path.
    following.current = false;
    autoScrolling.current = false;
    const pending = onLoadOlder();
    if (!pending) return;
    return Promise.resolve(pending).catch((error) => {
      const element = scrollRef.current;
      if (wasFollowing && element && transcriptIsNearEnd(element)) {
        following.current = true;
        setAtEnd(true);
      }
      throw error;
    });
  }, [onLoadOlder, scrollRef]);

  function pauseFollowing(scrollTop: number) {
    previewWheelTop.current = null;
    lastScrollTop.current = scrollTop;
    autoScrolling.current = false;
    following.current = false;
    messagesBeforeReply.current = null;
    heldAt.current = null;
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <ImageGalleryProvider images={galleryImages}>
        <div
          ref={scrollRef}
          data-testid="transcript"
          onPointerDown={(event) => {
            // A native scrollbar drag on a Page preview scrolls only the preview.
            if (event.target instanceof Element && event.target.matches(PAGE_PREVIEW_SCROLL))
              return;
            pauseFollowing(event.currentTarget.scrollTop);
          }}
          onTouchStart={(event) => {
            touchScrollTop.current = event.currentTarget.scrollTop;
            pauseFollowing(event.currentTarget.scrollTop);
          }}
          onTouchEnd={(event) => {
            // Reply swipes have no scrollend. Leave scrolling to the element that consumed it.
            if (
              event.touches.length === 0 &&
              touchScrollTop.current === event.currentTarget.scrollTop
            )
              followIfNearEnd();
          }}
          onScrollEnd={() => {
            previewWheelTop.current = null;
            followIfNearEnd();
            if (jumpScrolling.current) endJumpScroll();
          }}
          onWheel={(event) => {
            previewWheelTop.current = null;
            if (event.deltaY >= 0) return;
            const top = event.currentTarget.scrollTop;
            if (event.target instanceof Element && event.target.closest(PAGE_PREVIEW_SCROLL)) {
              // The preview may take this wheel, and a passive wheel event can arrive after the
              // browser has moved either one. Pause only once the chat itself moves up.
              previewWheelTop.current = lastScrollTop.current ?? top;
              return;
            }
            pauseFollowing(top);
          }}
          onScrollCapture={(event) => {
            touchScrollTop.current = null;
            const wheelTop = previewWheelTop.current;
            if (
              wheelTop !== null &&
              event.currentTarget.scrollTop >= wheelTop &&
              event.target instanceof Element &&
              event.target.matches(PAGE_PREVIEW_SCROLL)
            ) {
              // The preview took the wheel, so a later layout shift in the chat is not the reader.
              previewWheelTop.current = null;
            }
          }}
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            const scrolledDown = transcriptMovedDown(lastScrollTop.current, top);
            const wheelTop = previewWheelTop.current;
            if (wheelTop !== null && top < wheelTop) pauseFollowing(top);
            else {
              lastScrollTop.current = top;
              previewWheelTop.current = null;
            }
            const nearEnd = transcriptIsNearEnd(event.currentTarget);
            if (!showTail && hiddenWindowCount > 0 && top < 120 && !scrolledDown) {
              expandWindowRows(Math.min(exchangeItems.length, windowRows + WINDOW_EXPAND_STEP));
            }
            const held = isHeld(event.currentTarget, heldAt.current);
            setAtEnd(nearEnd && !held);
            markSeen();
            // A jump scroll owns the viewport until its animation settles; its
            // own near-end crossings must not re-arm tail-following.
            if (jumpScrolling.current || held) return;
            if (onLoadNewer) {
              pageNearEnd();
              return;
            }
            if (nearEnd) {
              if (scrolledDown) following.current = true;
              if (autoScrolling.current) {
                autoScrolling.current = false;
                setAutoScrollFallback(null);
              }
            } else if (!autoScrolling.current) {
              following.current = false;
            }
          }}
          className={`rk-scroll isolate flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto scroll-pt-(--chat-top-clearance) scroll-pb-7 pt-(--chat-top-clearance) pb-12 md:pb-13 ${TRANSCRIPT_CONTENT_PADDING}`}
          style={
            userBubble || botBubble
              ? ({
                  ...(userBubble
                    ? {
                        "--chat-user": userBubble.background,
                        "--chat-user-foreground": userBubble.foreground,
                      }
                    : {}),
                  ...(botBubble
                    ? {
                        "--chat-bot": botBubble.background,
                        "--chat-bot-foreground": botBubble.foreground,
                      }
                    : {}),
                } as CSSProperties)
              : undefined
          }
        >
          {!pointPanel && hiddenWindowCount > 0 && !showTail ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                expandWindowRows(Math.min(exchangeItems.length, windowRows + WINDOW_EXPAND_STEP))
              }
              aria-label={t`Show earlier messages`}
              className="self-center text-muted-foreground"
            >
              <Trans>Show earlier ({hiddenWindowCount} more)</Trans>
            </Button>
          ) : !pointPanel && olderCursor != null && !showTail ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={loadingOlder}
              onClick={() => void loadOlder()}
              aria-label={t`Load earlier messages`}
              className="self-center text-muted-foreground"
            >
              {loadingOlder ? <Spinner aria-label={t`Loading…`} /> : null}
              {t`Load earlier messages`}
            </Button>
          ) : null}
          {shownItems.map((item) => {
            if (item.kind === "voiceChat") {
              return (
                <div key={item.key}>
                  {item.messages[0] && separatorIds.has(item.messages[0].id) ? (
                    <TimeSeparator
                      createdAt={item.messages[0].createdAt}
                      locale={i18n.locale || "en"}
                    />
                  ) : null}
                  {voiceChatHoldsMessage(item, unreadDividerId) ? (
                    <UnreadDivider
                      afterSeparator={Boolean(
                        item.messages[0] && separatorIds.has(item.messages[0].id),
                      )}
                    />
                  ) : null}
                  <LazyVoiceChatCard
                    group={item}
                    revealMessageId={scrollRequest?.messageId}
                    onReveal={scrollToRequestedMessage}
                    onCallBack={onCallBack}
                  />
                </div>
              );
            }
            const message = item.message;
            const peerReceipt = isPeerReceiptBlocks(message.blocks);
            const selectable = selectMode && !peerReceipt && !message.id.startsWith("progress:");
            const isSelected = Boolean(selectable && selectedMessageIds?.has(message.id));
            const promptCard = message.blocks.some(
              (block) =>
                block.kind === "ask" ||
                block.kind === "mcp_approval" ||
                block.kind === "tool_question",
            );
            const productCards = message.blocks.some((block) => block.kind === "products");
            const swipe = peerReceipt || selectMode ? undefined : replySwipe(message);
            // A handoff and a routine event sit in upstream's own frames.
            const framedAlone = message.blocks.some(
              (block) => block.kind === "handoff" || block.kind === "routine_event",
            );
            const messageReactions = reactionView.reactions.get(message.id);
            return (
              <Fragment key={rowKey(helperRowKey(message))}>
                {separatorIds.has(message.id) ? (
                  <TimeSeparator createdAt={message.createdAt} locale={i18n.locale || "en"} />
                ) : null}
                {message.id === unreadDividerId ? (
                  <UnreadDivider afterSeparator={separatorIds.has(message.id)} />
                ) : null}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: row click toggles selection while preserving inner message button semantics */}
                <div
                  data-message-id={message.id}
                  data-message-selected={isSelected ? "true" : undefined}
                  onClick={
                    selectable && onToggleSelectMessage
                      ? (event) => {
                          event.stopPropagation();
                          onToggleSelectMessage(message.id, event.shiftKey, visibleSelectableIds);
                        }
                      : undefined
                  }
                  onKeyDown={
                    selectable && onToggleSelectMessage
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onToggleSelectMessage(message.id, event.shiftKey, visibleSelectableIds);
                          }
                        }
                      : undefined
                  }
                  className={`${peerReceipt ? "relative" : "group/message relative hover:z-[1]"} ${
                    selectable ? "cursor-pointer rounded-xl px-1.5 py-0.5 transition-colors" : ""
                  } ${isSelected ? "bg-link/12 ring-1 ring-link/35" : ""}`}
                >
                  <div
                    className={
                      peerReceipt
                        ? undefined
                        : `relative flex ${selectable ? "items-start gap-2.5" : ""}`
                    }
                  >
                    {selectable && onToggleSelectMessage ? (
                      // biome-ignore lint/a11y/useSemanticElements: custom styled checkbox button preserves Shift-click range selection without nesting interactive controls
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label="Select message"
                        className={`relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors outline-none after:absolute after:-inset-2.5 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 ${
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input bg-transparent dark:bg-input/30"
                        }`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onToggleSelectMessage(message.id, event.shiftKey, visibleSelectableIds);
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="grid place-content-center text-current [&>svg]:size-3.5"
                        >
                          {isSelected ? <Check /> : null}
                        </span>
                      </button>
                    ) : null}
                    <div
                      {...swipe}
                      data-testid={peerReceipt ? undefined : "message-bubble-frame"}
                      // Card frames keep only the 8rem reserve beside them; the action rail reads this.
                      data-card-frame={
                        !peerReceipt && (promptCard || productCards) ? "" : undefined
                      }
                      className={
                        peerReceipt
                          ? undefined
                          : framedAlone
                            ? messageFrame(message, pageView.pages.has(message.id), meId)
                            : promptCard
                              ? "relative w-full min-w-0 max-w-[min(calc(100%_-_8rem),36rem)] [@media(hover:none)]:max-w-xl"
                              : // Product cards scroll across the transcript, wider than a bubble, but
                                // still leave room for the actions beside them.
                                productCards
                                ? "relative w-full min-w-0 max-w-[calc(100%_-_8rem)] [@media(hover:none)]:max-w-none"
                                : `relative ${
                                    message.blocks.some(
                                      (block) =>
                                        block.kind === "app_connect" ||
                                        block.kind === "page" ||
                                        block.kind === "computer" ||
                                        block.kind === "phone_call",
                                    ) ||
                                    pageView.pages.has(message.id) ||
                                    (showToolActivity && hasWork(message.blocks))
                                      ? "w-full"
                                      : "w-fit"
                                  } min-w-0 ${bubbleFrameWidth(message.role)}`
                      }
                    >
                      {swipe ? (
                        <Reply
                          aria-hidden
                          size={18}
                          className="pointer-events-none absolute -left-8 top-2.5 hidden text-muted-foreground [[data-reply-ready]>&]:block"
                        />
                      ) : null}
                      <MessageView
                        artifactTarget={artifactTarget}
                        message={message}
                        arrivedLive={liveArrivals.has(message.id)}
                        separateAnswers={separateAnswers.get(message.id)}
                        meId={meId}
                        markedUnread={message.id === markedUnreadMessageId}
                        mentions={mentionView.mentions.get(message.id)}
                        pages={pageView.pages.get(message.id)}
                        isPageSuperseded={pageView.isSuperseded}
                        canAnswer={answerableAskIds.has(message.id)}
                        canDismiss={dismissableAskIds.has(message.id)}
                        onOpenBot={onOpenBot}
                        onOpenPeerMessages={onOpenPeerMessages}
                        peerExchange={exchanges.lines.get(message.id)}
                        hideSenderLabel={
                          isHandoff(message) ||
                          continuedSenderIds.has(message.id) ||
                          ownContinuedIds.has(message.id)
                        }
                        onAnswer={onAnswer}
                        speakerName={
                          peerReceipt
                            ? undefined
                            : message.role === "bot"
                              ? (memberName?.(message.botId) ??
                                (message.botId ? peerBot(message.botId)?.name : undefined))
                              : undefined
                        }
                        memberName={memberName}
                        mentionTargets={mentionTargets}
                        peerBot={peerBot}
                        replyParent={
                          message.replyToMessageId
                            ? messageById.get(message.replyToMessageId)
                            : undefined
                        }
                        onJumpToMessage={jumpToMessage}
                        onRefresh={onRefresh}
                        onBotChanged={onBotChanged}
                        onAddRoutine={onAddRoutine}
                        previousAt={previousAtById.get(message.id)}
                        separated={separatorIds.has(message.id)}
                        voiceReady={voiceReady}
                        speaking={speakingMessageId === message.id}
                        callHoldsSpeaker={callHoldsSpeaker}
                        onSpeak={onSpeak}
                        onOpenComputer={onOpenComputer}
                        onReleaseComputer={onReleaseComputer}
                        onOpenImportSetup={onOpenImportSetup}
                        onOpenAgentImport={onOpenAgentImport}
                        onOpenApprovalSettings={onOpenApprovalSettings}
                        rpc={rpc}
                        showToolActivity={showToolActivity}
                        onReply={onReply}
                        onMarkUnread={onMarkUnread}
                        onReact={onReact}
                        onDeleteMessage={selectMode ? undefined : onDeleteMessage}
                        onDeleteFromHere={selectMode ? undefined : onDeleteFromHere}
                        onSelectMessages={selectMode ? undefined : onEnterSelectMode}
                      />
                    </div>
                  </div>
                  {sideChats?.get(message.id)}
                  {!peerReceipt ? (
                    <MessageReactionChips reactions={messageReactions} align="start" />
                  ) : null}
                </div>
              </Fragment>
            );
          })}
          <PendingVoiceNotes target={artifactTarget} />
          <PendingOutbox
            target={artifactTarget}
            senderLabel={lastIsOwn ? undefined : <OwnSenderLabel />}
            onConnectModel={onConnectModel}
          />
          {running && activity?.quotaRetryAt !== undefined ? (
            <div role="status" className="px-1 text-body text-muted-foreground">
              {activityLine}
            </div>
          ) : running &&
            (retrying || !messages.some(isComposingProgress)) &&
            (pointPanel || retrying || idleBots.length > 0 || workingBots.length === 0) ? (
            pointPanel ? (
              <pointPanel.Working
                bots={workingBots}
                activity={activityLine}
                retrying={retrying}
                messages={messages}
              />
            ) : (
              <ActiveBotGlyph bots={retrying ? workingBots : idleBots} label={workingLabel} />
            )
          ) : null}
        </div>
      </ImageGalleryProvider>
      <span role="status" data-testid="reply-announcement" className="sr-only">
        {announcement}
      </span>
      {quoteDraft ? (
        <QuoteSelectionButton
          floatingHeader={floatingHeader}
          range={quoteDraft.range}
          scrollRef={scrollRef}
          onQuote={applyQuote}
        />
      ) : null}
      {selectMode && onExitSelectMode && onDeleteSelectedMessages ? (
        <div
          data-testid="message-select-bar"
          className="absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-popover/95 px-4 py-2 text-body-sm shadow-lg backdrop-blur"
        >
          <span className="font-medium text-foreground">
            {selectedMessageIds?.size ?? 0} selected
          </span>
          <span className="hidden text-muted-foreground sm:inline">Shift+click for range</span>
          <Button size="sm" variant="ghost" disabled={deletingMessages} onClick={onExitSelectMode}>
            <X size={14} aria-hidden="true" />
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            data-testid="message-select-delete"
            disabled={deletingMessages || (selectedMessageIds?.size ?? 0) === 0}
            onClick={onDeleteSelectedMessages}
          >
            <Trash2 size={14} aria-hidden="true" />
            {deletingMessages ? "Deleting…" : `Delete ${selectedMessageIds?.size ?? 0}`}
          </Button>
        </div>
      ) : null}
      <JumpToLatest ref={jumpButtonRef} hidden={atEnd} unseen={unseen} onClick={jumpToLatest} />
    </div>
  );
});

function isHeld(element: HTMLElement, heldAt: number | null): boolean {
  return heldAt !== null && Math.abs(element.scrollTop - heldAt) < 1;
}
