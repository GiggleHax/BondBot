import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTypedText } from "@rakazo/chat-ui/hooks";
import { useUserMarkdown } from "@rakazo/chat-ui/user-markdown";
import {
  ChatMarkdown,
  ChatReasoningMarkdown,
  LinkifiedText,
  withBlockMentions,
} from "@rakazo/chat-ui/web";
import type {
  BotAvatarSet,
  CardAnswer,
  ComputerReleaseReason,
  LoginFieldInput,
  MessageBlock,
  MessageReaction,
  ThreadMessage,
} from "@rakazo/contracts";
import { consecutiveImageRun, isAttachmentAudioMimeType } from "@rakazo/contracts";
import type { ChildBotBlock, PeerExchange, UserMentionTarget } from "@rakazo/core";
import {
  accountDisplay,
  blocksWithoutQuoteComments,
  botNameColor,
  isPeerReceiptBlocks,
  isPendingSendMessage,
  isRunningHelperCard,
  isToolActivityBlock,
  messageAuthorName,
  otherAuthor,
  personColors,
  productOffset,
  splitMentionText,
  visibleReplyStamp,
} from "@rakazo/core";
import { skippedImageLabel } from "@rakazo/i18n/image-skip";
import { webTokensForAppearance } from "@rakazo/ui-tokens";
import {
  BotAvatar,
  CopyTextFallback,
  cn,
  resolvePersonaColorDef,
  useCopyText,
} from "@rakazo/ui-web";
import { Check, ChevronRight, Copy, Users } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import {
  memo,
  Suspense,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CollaborationMarker } from "../../../components/ai/CollaborationMarker";
import { BuiCard } from "../../../components/ai/primitives";
import { ComputerCard } from "../../../components/computers/ComputerCard";
import { ErrorBoundary, SectionLoadFailed } from "../../../components/ErrorBoundary";
import { ModelSwitchNote } from "../../../components/ModelSwitchNote";
import { ArtifactFileCard } from "../../../components/messages/ArtifactFileCard";
import { AskCard } from "../../../components/messages/AskCard";
import { ChatBubble } from "../../../components/messages/ChatBubble";
import { CloudAgentCard } from "../../../components/messages/CloudAgentCard";
import { LazyOutgoingDraftCard } from "../../../components/messages/LazyOutgoingDraftCard";
import { McpAppFrame } from "../../../components/messages/McpAppFrame";
import { StampTime } from "../../../components/messages/StampTime";
import { SubagentCard } from "../../../components/messages/SubagentCard";
import {
  StandaloneThinkingActivity,
  ThinkingDisclosure,
} from "../../../components/messages/ToolActivityDisclosure";
import { WorkTimeline } from "../../../components/messages/work-timeline/WorkTimeline";
import { revealReply } from "../../../components/messages/work-timeline/work-motion";
import {
  replyUnderway,
  withoutWork,
  workOf,
} from "../../../components/messages/work-timeline/work-steps";
import { PageBlockCard } from "../../../components/pages/PageBlockCard";
import { webLogoAvatarActivity } from "../../../lib/bots/logo-avatar-activity";
import {
  renderableMessageBlocks,
  shouldRenderToolCard,
} from "../../../lib/chat/tool-activity-view";
import { messageProviderLabel } from "../../../lib/integrations/messaging";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import type { PageBlock } from "../../../lib/pages/page-cards";
import { useAppTheme, useOpenPage } from "../../../lib/pages/pages";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import { replyRendered } from "../../../lib/platform/reply-timing";
import { typingEffectPreference } from "../../../lib/preferences/chat-style-prefs";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { reasoningPreference } from "../../../lib/reasoning-preference";
import { AvatarDownloadMenu } from "../bots/avatar-download-menu";
import type { ImportSetupTarget } from "../bots/import-setup-card";
import { ImportSetupCard } from "../bots/import-setup-card";
import { PointSourceCard } from "../point-ask/point-ask-lazy";
import { PointPanelContext } from "../point-ask/point-panel-context";
import { QuoteWells, ReplyLine } from "./chat-context";
import { FALLBACK_BOT_COLOR, previewMessageText } from "./chat-shared";
import { FoldableText } from "./foldable-text";
import { HandoffRow } from "./handoff-row";
import type { GalleryImage } from "./image-gallery";
import { MessageImageRow } from "./image-gallery";
import {
  AppConnectCard,
  ArtifactImage,
  BotMention,
  ChartBlockView,
  ChoiceCard,
  McpApprovalCard,
} from "./message-cards";
import { MessageHoverActions } from "./message-hover-actions";
import { OwnSenderLabel } from "./own-sender-label";
import { RoutineEventRow } from "./routine-event-row";
import { TrialUpgradeCard } from "./trial-upgrade-card";

const ProductMessage = lazyComponent(() =>
  import("./product-message").then((module) => module.ProductMessage),
);

const McpAppCard = lazyComponent(() =>
  import("../../../components/messages/McpAppCard").then((module) => module.McpAppCard),
);

const ToolQuestionCard = lazyComponent(() =>
  import("../../../components/messages/ToolQuestionCard").then((module) => module.ToolQuestionCard),
);

const SkillDraftCard = lazyComponent(() =>
  import("../../../components/teach/SkillDraftCard").then((module) => module.SkillDraftCard),
);

const PhoneCallCard = lazyComponent(() =>
  import("../../../components/phone-calls/PhoneCallCard").then((module) => module.PhoneCallCard),
);

export const MessageView = memo(function MessageView({
  artifactTarget,
  canAnswer,
  separateAnswers,
  canDismiss,
  message,
  meId,
  mentions,
  pages,
  isPageSuperseded,
  onAnswer,
  onOpenBot,
  onOpenPeerMessages,
  peerExchange,
  hideSenderLabel,
  speakerName,
  memberName,
  mentionTargets,
  peerBot,
  replyParent,
  onViewReplies,
  onJumpToMessage,
  onRefresh,
  onBotChanged,
  onAddRoutine,
  previousAt,
  separated,
  voiceReady,
  speaking,
  callHoldsSpeaker,
  onSpeak,
  onOpenComputer,
  onReleaseComputer,
  onOpenImportSetup,
  onOpenAgentImport,
  onOpenApprovalSettings,
  rpc,
  showToolActivity,
  onReply,
  onMarkUnread,
  markedUnread = false,
  onReact,
  onDeleteMessage,
  onDeleteFromHere,
  onSelectMessages,
  arrivedLive = false,
}: {
  artifactTarget: ArtifactTarget;
  canAnswer: boolean;
  separateAnswers?: ReadonlySet<MessageBlock>;
  canDismiss: boolean;
  message: ThreadMessage;
  /** The signed-in person; anyone else's message is named and set apart. */
  meId?: string;
  /** Bots this reply announces, named inline in its text. */
  mentions?: readonly ChildBotBlock[];
  /** Pages saved just before this reply, drawn under its text. */
  pages?: readonly PageBlock[];
  /** Whether a later card in the chat shows the same page. */
  isPageSuperseded?: (messageId: string, block: PageBlock) => boolean;
  onAnswer: (
    message: ThreadMessage,
    text: CardAnswer["answer"],
    fields?: LoginFieldInput[],
    dismiss?: boolean,
    remember?: false,
  ) => Promise<void>;
  onOpenBot: (botId: string) => void;
  onOpenPeerMessages: (peer: { peerBotId: string; peerBotName: string }) => void;
  /** The adjacent receipts represented by this peer line. */
  peerExchange?: PeerExchange;
  hideSenderLabel?: boolean;
  speakerName?: string;
  mentionTargets?: (text: string) => UserMentionTarget[];
  memberName?: (botId: string | undefined) => string | undefined;
  peerBot: (
    botId: string,
  ) => { name?: string; color: string; status?: string; avatarSet?: BotAvatarSet } | undefined;
  replyParent?: ThreadMessage;
  onViewReplies?: (id: string) => void;
  onJumpToMessage?: (messageId: string) => void;
  onRefresh: () => Promise<void>;
  onBotChanged: () => Promise<void>;
  onAddRoutine: (name: string, prompt: string) => void;
  voiceReady: boolean;
  speaking: boolean;
  /** An active call owns the speaker, so new reads wait until it ends. */
  callHoldsSpeaker: boolean;
  onSpeak: (message: ThreadMessage) => void;
  onOpenComputer: (botId?: string, takeControl?: boolean) => void;
  onReleaseComputer: (
    botId: string,
    runId: string | undefined,
    reason: ComputerReleaseReason,
  ) => Promise<void>;
  /** Opens where an imported item's setup is finished. */
  onOpenImportSetup?: (target: ImportSetupTarget) => void;
  /** Opens the agent import, for the option a first bot's opening question offers. */
  onOpenAgentImport?: () => void;
  onOpenApprovalSettings?: () => void;
  rpc: ReturnType<typeof createSpaceRpc>;
  showToolActivity: boolean;
  /** When the previous visible chat item was posted, for a delayed reply's clock. */
  previousAt?: string;
  /** A time separator sits above this message. */
  separated?: boolean;
  onReply: (message: ThreadMessage) => void;
  onMarkUnread?: (message: ThreadMessage) => void;
  markedUnread?: boolean;
  onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  onDeleteMessage?: (message: ThreadMessage) => void;
  onDeleteFromHere?: (message: ThreadMessage) => void;
  onSelectMessages?: (message: ThreadMessage) => void;
  /** A finished reply that arrived while the chat was open and was not streamed, so it types in. */
  arrivedLive?: boolean;
}) {
  const { t } = useLingui();
  const surface = webTokensForAppearance(useAppTheme());
  const isNarration =
    message.role === "bot" &&
    message.blocks.length > 0 &&
    message.blocks.every(
      (block) =>
        block.kind === "text" ||
        block.kind === "progress" ||
        block.kind === "steps" ||
        block.kind === "reasoning" ||
        block.kind === "thinking",
    );
  useEffect(() => {
    replyRendered(message);
  }, [message]);
  const isLive = message.id.startsWith("progress:");
  // The row keeps its place from the first step to the finished reply (useRowKeys).
  const [startedLive] = useState(isLive);
  const showReasoning = reasoningPreference.use();
  // What a finished reply's calls were given and returned, fetched when a step is opened.
  const loadUsage =
    !isLive && message.runId
      ? async () => {
          const usage = await rpc.threads.toolUsage({ ...artifactTarget, messageId: message.id });
          return usage?.groups.flat() ?? null;
        }
      : undefined;
  const latestRun =
    isLive && message.runId ? { threadId: message.threadId, runId: message.runId } : undefined;
  const quoteMessageId = message.id.includes(":") ? undefined : message.id;

  const pointPanel = use(PointPanelContext);
  // Only what is drawn names the mentioned bots; copy, quote, and speech keep the original text.
  // A reply's quote comments show under their quotes, not again in its text.
  const blocks = useMemo(() => {
    const quoted = blocksWithoutQuoteComments(message.blocks, message.replyQuotes);
    const own = pointPanel ? pointPanel.withoutCaptures(quoted) : quoted;
    const withMentions = mentions?.length
      ? withBlockMentions(
          own,
          mentions.map((bot) => ({ id: bot.botId, name: bot.name })),
        )
      : own;
    // A voice note's words sit under the player, not above it.
    const audio = withMentions.filter(
      (block) => block.kind === "file" && isAttachmentAudioMimeType(block.mimeType),
    );
    if (!audio.length) return withMentions;
    return [...audio, ...withMentions.filter((block) => !audio.includes(block))];
  }, [message.blocks, message.replyQuotes, mentions, pointPanel]);
  const openPage = useOpenPage();
  const pageCards = pages?.length ? (
    <div className="mt-3 flex flex-col gap-3">
      {pages.map((page) => (
        <PageBlockCard
          key={`${page.pageId}:${page.version}`}
          block={page}
          updated={isPageSuperseded?.(message.id, page) ?? false}
        />
      ))}
    </div>
  ) : null;
  const work = useMemo(
    () => (showToolActivity ? workOf(message.blocks, showReasoning) : null),
    [showToolActivity, message.blocks, showReasoning],
  );
  const visibleBlocks = renderableMessageBlocks(blocks, showToolActivity, showReasoning);
  // Its steps and thinking stand above the reply, not inside it.
  const bodyBlocks = showToolActivity ? withoutWork(visibleBlocks) : visibleBlocks;
  const replyAt = visibleReplyStamp(
    { ...message, blocks: visibleBlocks },
    { previousAt, separated },
  );
  const renderMention = useCallback(
    (id: string) => {
      const block = mentions?.find((bot) => bot.botId === id);
      return block ? (
        <BotMention
          block={block}
          avatarSet={peerBot(id)?.avatarSet}
          color={peerBot(id)?.color}
          onOpenBot={onOpenBot}
        />
      ) : undefined;
    },
    [mentions, onOpenBot, peerBot],
  );
  const author = message.role === "user" ? otherAuthor(message.author, meId) : undefined;
  const person = author ? personColors(author.id, surface) : undefined;
  const speakerBot = message.botId ? peerBot?.(message.botId) : undefined;
  const quoteWells = message.replyQuotes?.length ? (
    <QuoteWells quotes={message.replyQuotes} onJump={onJumpToMessage} />
  ) : null;
  const firstTextIndex = blocks.findIndex((block) => block.kind === "text");
  const pointMark = pointPanel ? <pointPanel.Mark blocks={blocks} /> : null;
  const quotesOnly = Boolean(quoteWells) && firstTextIndex === -1;
  const speakerColorDef = useMemo(
    () => resolvePersonaColorDef(message.botId ?? "bot", speakerBot?.color),
    [message.botId, speakerBot?.color],
  );
  // Anchored below the speaker and reply line so the rail centers on the bubble itself.
  // A message with text and attachments anchors it on its first text bubble.
  const canReadAloud =
    firstTextIndex !== -1 ||
    message.blocks.some((block) => block.kind === "feedback_receipt" || block.kind === "products");
  const hoverAnchorIndex =
    firstTextIndex === -1 ? blocks.findIndex((block) => block.kind === "ask") : firstTextIndex;
  const peerReceipt = isPeerReceiptBlocks(message.blocks);
  const markdown = useUserMarkdown(message.role === "user" && !pointPanel ? blocks : undefined);
  const hoverActions =
    peerReceipt || pointPanel ? null : (
      <MessageHoverActions
        markdown={markdown}
        message={message}
        side={message.role === "user" ? "start" : "end"}
        speakerName={speakerName ?? author?.name}
        onReply={onReply}
        onMarkUnread={onMarkUnread}
        markedUnread={markedUnread}
        pageTarget={isLive ? undefined : artifactTarget}
        skipImageTarget={meId && message.author?.id === meId ? artifactTarget : undefined}
        onReact={onReact}
        onDelete={onDeleteMessage}
        onDeleteFromHere={onDeleteFromHere}
        onSelectMessages={onSelectMessages}
        speech={
          voiceReady && !isLive && canReadAloud && message.role !== "user"
            ? { speaking, disabled: callHoldsSpeaker && !speaking, onSpeak: () => onSpeak(message) }
            : undefined
        }
      />
    );
  const messageContext = (
    <>
      {hideSenderLabel ? null : speakerName ? (
        <div
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
          dir="auto"
          style={{ color: botNameColor(speakerColorDef.hex, surface) }}
        >
          <AvatarDownloadMenu name={speakerName}>
            <BotAvatar
              color={speakerBot?.color ?? FALLBACK_BOT_COLOR}
              avatarSet={speakerBot?.avatarSet}
              identity={message.botId}
              size={22}
            />
          </AvatarDownloadMenu>
          {speakerName}
        </div>
      ) : author && person ? (
        <div
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
          dir="auto"
          style={{ color: person.name }}
        >
          <span
            aria-hidden
            className="grid size-[22px] shrink-0 place-items-center rounded-full text-label"
            style={{ backgroundColor: person.avatar, color: person.avatarText }}
          >
            {accountDisplay(author, author.name).initial}
          </span>
          {author.name}
        </div>
      ) : message.role === "user" && !isPeerReceiptBlocks(message.blocks) ? (
        <OwnSenderLabel />
      ) : null}
      {quotesOnly ? (
        <div className="flex justify-start">
          <div className="relative flex w-fit max-w-full justify-start [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap">
            <div
              data-testid="message-user-bubble"
              className={cn(
                "max-w-full rounded-2xl px-4 py-2.5 text-body-lg",
                author ? "bg-muted text-foreground" : "bg-chat-user text-chat-user-foreground",
              )}
              style={person ? { backgroundColor: person.bubble } : undefined}
            >
              {quoteWells}
            </div>
            {hoverActions}
          </div>
        </div>
      ) : null}
      {onViewReplies && message.role === "user" && !isPendingSendMessage(message) ? (
        <ReplyLine
          target={artifactTarget}
          message={message}
          meId={meId}
          fallbackText={replyParent ? previewMessageText(replyParent) : undefined}
          author={messageAuthorName(
            {
              role: message.replyPreview?.role ?? replyParent?.role,
              botId: message.replyPreview?.botId ?? replyParent?.botId,
              author: message.replyPreview?.author ?? replyParent?.author,
            },
            meId,
            (botId) => (botId ? peerBot(botId)?.name : undefined) ?? memberName?.(botId),
            { you: t`You`, bot: t`Bot` },
          )}
          onViewReplies={onViewReplies}
        />
      ) : null}
    </>
  );
  const workOnly = isNarration && bodyBlocks.length === 0;
  const timeline = work ? (
    <div className={workOnly ? "relative" : "relative mb-1.5"}>
      <WorkTimeline
        work={work}
        live={isLive}
        replying={isLive && replyUnderway(message.blocks)}
        finishedAt={message.createdAt}
        loadUsage={loadUsage}
        latestRun={latestRun}
        face={
          hideSenderLabel || !speakerName ? (
            <BotAvatar
              color={speakerBot?.color ?? FALLBACK_BOT_COLOR}
              avatarSet={speakerBot?.avatarSet}
              identity={message.botId}
              size={22}
            />
          ) : undefined
        }
      />
      {workOnly ? hoverActions : null}
    </div>
  ) : null;
  // Both shapes of a message keep the timeline in the same place, so it stays mounted when a
  // finished reply brings cards the live one did not have.
  if (isNarration) {
    if (workOnly) {
      return work ? (
        <>
          {messageContext}
          {timeline}
        </>
      ) : null;
    }
    if (bodyBlocks.every((block) => block.kind === "thinking")) {
      return (
        <>
          {messageContext}
          {timeline}
          <div className="relative space-y-1">
            <StandaloneThinkingActivity
              items={bodyBlocks.map((block) => block.text)}
              live={isLive}
            />
            {hoverActions}
          </div>
          {pageCards}
        </>
      );
    }
    const narrationThinking = bodyBlocks.flatMap((block) =>
      block.kind === "thinking" ? [block.text] : [],
    );
    const firstNarrationThinking = bodyBlocks.findIndex((block) => block.kind === "thinking");
    const lastNarrationThinking = bodyBlocks.findLastIndex((block) => block.kind === "thinking");
    return (
      <>
        {messageContext}
        {timeline}
        <ReplyReveal
          enabled={startedLive && Boolean(work)}
          delay={isLive ? 0 : 250}
          className="relative w-fit max-w-full [@media(hover:none)]:w-full"
        >
          <div className="flex w-fit max-w-full justify-start gap-2 [@media(hover:none)]:w-full">
            <ChatBubble speaker="bot" className="space-y-2.5">
              {bodyBlocks.map((block, i) => {
                if (block.kind === "thinking") {
                  if (i !== firstNarrationThinking) return null;
                  return (
                    <ThinkingDisclosure
                      key={i}
                      items={narrationThinking}
                      live={isLive && lastNarrationThinking === bodyBlocks.length - 1}
                    />
                  );
                }
                if (block.kind === "text" || block.kind === "progress") {
                  return (
                    <div
                      key={i}
                      data-quote-message-id={block.kind === "text" ? quoteMessageId : undefined}
                    >
                      <TypedMarkdown
                        text={block.text}
                        streaming={block.kind === "progress"}
                        typeIn={arrivedLive && !startedLive}
                        renderMention={renderMention}
                        onOpenPage={openPage}
                      />
                    </div>
                  );
                }
                if (block.kind === "reasoning") {
                  return (
                    <ReasoningBlock
                      key={i}
                      reasoning={block.reasoning}
                      live={isLive}
                      latestRun={
                        i ===
                        bodyBlocks.findLastIndex((candidate) => candidate.kind === "reasoning")
                          ? latestRun
                          : undefined
                      }
                    />
                  );
                }
                return null;
              })}
            </ChatBubble>
            {replyAt ? (
              <StampTime at={replyAt} label={t`Replied at`} className="self-end pb-1 text-label" />
            ) : null}
          </div>
          {hoverActions}
        </ReplyReveal>
        {pageCards}
      </>
    );
  }
  const standaloneThinking = blocks.flatMap((block) =>
    block.kind === "thinking" && shouldRenderToolCard(block, showToolActivity) ? [block.text] : [],
  );
  const lastStandaloneThinking = blocks.findLastIndex(
    (block) => block.kind === "thinking" && shouldRenderToolCard(block, showToolActivity),
  );
  return (
    <>
      {messageContext}
      {timeline}
      <ReplyReveal
        enabled={startedLive && Boolean(work)}
        delay={isLive ? 0 : 250}
        className="relative flex flex-col gap-2"
      >
        {blocks.map((block, i) => {
          if (block.kind === "thinking" && shouldRenderToolCard(block, showToolActivity)) {
            if (i !== lastStandaloneThinking) return null;
            const trailingOnlyActivity = blocks
              .slice(i + 1)
              .every((later) => later.kind === "progress" && later.activity === true);
            return (
              <StandaloneThinkingActivity
                key={i}
                items={standaloneThinking}
                live={isLive && trailingOnlyActivity}
              />
            );
          }
          if (isToolActivityBlock(block)) return null;
          if (block.kind === "handoff") {
            const from = memberName?.(block.fromBotId) ?? t`bot`;
            const to = memberName?.(block.toBotId) ?? t`bot`;
            return <HandoffRow key={i} from={from} to={to} text={block.text} />;
          }
          if (block.kind === "bot_message_sent" || block.kind === "bot_message_received") {
            const sent = block.kind === "bot_message_sent";
            if (
              i !==
              blocks.findIndex(
                (b) => b.kind === "bot_message_sent" || b.kind === "bot_message_received",
              )
            )
              return null;
            const peer = peerExchange?.peerBotName ?? (sent ? block.toBotName : block.fromBotName);
            const peerBotId = sent ? block.toBotId : block.fromBotId;
            const count = peerExchange?.count ?? 1;
            const label =
              count > 1
                ? plural(count, { one: `# message with ${peer}`, other: `# messages with ${peer}` })
                : sent
                  ? t`Messaged ${peer}`
                  : t`Message from ${peer}`;
            return (
              <CollaborationMarker
                key={i}
                peerName={peer}
                color={peerBot(peerBotId)?.color ?? FALLBACK_BOT_COLOR}
                avatarSet={peerBot(peerBotId)?.avatarSet}
                identity={peerBotId}
                label={label}
                onClick={() => onOpenPeerMessages({ peerBotId, peerBotName: peer })}
              />
            );
          }
          if (block.kind === "channel_message") {
            return (
              <div
                key={i}
                className="flex items-center justify-center gap-2 py-1 text-body text-muted-foreground"
              >
                <span className="shrink-0">
                  {messageProviderLabel(block.provider, block.transport)}
                </span>
                <span>
                  {block.fromLabel}: {block.text}
                </span>
              </div>
            );
          }
          if (block.kind === "model_switch") {
            return (
              <ModelSwitchNote
                key={i}
                provider={block.provider}
                modelId={block.modelId}
                thinkingLevel={block.thinkingLevel}
                createdAt={message.createdAt}
              />
            );
          }
          if (block.kind === "routine_event") {
            return <RoutineEventRow key={i} block={block} botId={message.botId} rpc={rpc} />;
          }
          if (block.kind === "meta") {
            return (
              <div
                key={i}
                className="flex items-center justify-center gap-2 py-1 text-body text-muted-foreground"
              >
                <span className="text-warning">◷</span>
                <span>{block.text}</span>
              </div>
            );
          }
          if (block.kind === "progress") {
            return (
              <div
                key={i}
                className="flex w-fit max-w-full justify-start [@media(hover:none)]:w-full"
              >
                <ChatBubble speaker="bot">
                  <TypedMarkdown
                    text={block.text}
                    streaming
                    renderMention={renderMention}
                    onOpenPage={openPage}
                  />
                </ChatBubble>
              </div>
            );
          }
          if (block.kind === "reasoning") {
            return showToolActivity ? null : (
              <ReasoningBlock
                key={i}
                reasoning={block.reasoning}
                live={isLive}
                latestRun={
                  i === blocks.findLastIndex((candidate) => candidate.kind === "reasoning")
                    ? latestRun
                    : undefined
                }
              />
            );
          }
          if (block.kind === "subagent") {
            const onStop =
              message.botId && isRunningHelperCard(message)
                ? () => rpc.threads.stopHelper({ ...artifactTarget, messageId: message.id })
                : undefined;
            return <SubagentCard key={i} message={message} block={block} onStop={onStop} />;
          }
          if (block.kind === "child_bot") {
            return (
              <div key={i} className="flex items-center gap-1.5 text-body-lg">
                <BotMention
                  block={block}
                  color={peerBot(block.botId)?.color}
                  avatarSet={peerBot(block.botId)?.avatarSet}
                  onOpenBot={onOpenBot}
                />
                {block.status === "created" ? null : (
                  <span className="text-muted-foreground">
                    {block.status === "archived" ? <Trans>archived</Trans> : <Trans>deleted</Trans>}
                  </span>
                )}
              </div>
            );
          }
          if (block.kind === "choice") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return <ChoiceCard key={i} botId={botId} block={block} onBotChanged={onBotChanged} />;
          }
          if (block.kind === "app_connect") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return (
              <div key={i} className="flex justify-start">
                <AppConnectCard
                  botId={botId}
                  threadId={message.threadId}
                  messageId={message.id}
                  block={block}
                />
              </div>
            );
          }
          if (block.kind === "page") {
            return (
              <PageBlockCard
                key={i}
                block={block}
                updated={isPageSuperseded?.(message.id, block) ?? false}
              />
            );
          }
          if (block.kind === "products") {
            return (
              <ErrorBoundary key={i} fallback={<SectionLoadFailed />}>
                <Suspense fallback={null}>
                  <ProductMessage
                    messageId={message.id}
                    items={block.items}
                    offset={productOffset(blocks, i)}
                    target={artifactTarget}
                  />
                </Suspense>
              </ErrorBoundary>
            );
          }
          if (block.kind === "chart") {
            return (
              <div key={i} className="flex justify-start">
                <ChartBlockView name={block.name} spec={block.spec} data={block.data} />
              </div>
            );
          }
          if (block.kind === "app") {
            return (
              <div key={i} className="flex justify-start">
                <Suspense fallback={<McpAppFrame block={block} />}>
                  <McpAppCard block={block} target={artifactTarget} />
                </Suspense>
              </div>
            );
          }
          if (block.kind === "tool_question") {
            return (
              <div key={i} className="flex justify-start">
                <Suspense fallback={null}>
                  <ToolQuestionCard
                    block={block}
                    messageId={message.id}
                    target={artifactTarget}
                    canAnswer={canAnswer}
                  />
                </Suspense>
              </div>
            );
          }
          if (block.kind === "feedback_receipt") {
            return (
              <BuiCard
                key={i}
                data-testid="feedback-receipt"
                className="grid min-w-0 gap-1.5 px-4 py-3"
              >
                <div className="font-medium text-label">
                  {block.reportKind === "bug" ? (
                    <Trans>Bug report sent</Trans>
                  ) : (
                    <Trans>Feedback sent</Trans>
                  )}
                </div>
                <p dir="auto" className="whitespace-pre-wrap wrap-anywhere text-body">
                  {block.description}
                </p>
                <div className="wrap-anywhere text-caption text-muted-foreground">
                  <Trans>Receipt {block.reportId}</Trans>
                </div>
              </BuiCard>
            );
          }
          if (block.kind === "import_setup") {
            return (
              <div key={i} className="flex justify-start">
                <ImportSetupCard
                  botId={"botId" in artifactTarget ? artifactTarget.botId : message.botId}
                  block={block}
                  onOpen={onOpenImportSetup}
                />
              </div>
            );
          }
          if (block.kind === "mcp_approval") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return (
              <div key={i} className="flex justify-start">
                <McpApprovalCard
                  botId={botId}
                  threadId={message.threadId}
                  messageId={message.id}
                  block={block}
                />
              </div>
            );
          }
          if (block.kind === "trial_upgrade") {
            return (
              <div key={i} className="flex justify-start">
                <TrialUpgradeCard />
              </div>
            );
          }
          if (block.kind === "image") {
            // A message's pictures sit in one row, so only the first of a run draws it.
            const run = consecutiveImageRun(blocks, i);
            if (!run) return null;
            const pictures: GalleryImage[] = run.map((next) => ({
              artifactId: next.artifactId,
              name: next.name,
              mimeType: next.mimeType,
              target: artifactTarget,
              threadId: message.threadId,
              messageId: message.id,
            }));
            return (
              <div key={i} className="flex flex-col items-start gap-1">
                {pictures.length === 1 ? (
                  <ArtifactImage
                    target={artifactTarget}
                    artifactId={block.artifactId}
                    name={block.name}
                    threadId={message.threadId}
                    messageId={message.id}
                  />
                ) : (
                  <MessageImageRow images={pictures} />
                )}
                {run
                  .filter((image) => image.skipModel)
                  .map((image) => (
                    <span
                      key={image.artifactId}
                      className="max-w-full wrap-anywhere text-label text-muted-foreground"
                    >
                      {skippedImageLabel(image.name)}
                    </span>
                  ))}
              </div>
            );
          }
          if (block.kind === "point_source")
            return (
              <Suspense key={i} fallback={null}>
                <PointSourceCard block={block} />
              </Suspense>
            );
          if (block.kind === "file") {
            return (
              <div key={i} className="flex justify-start">
                <ArtifactFileCard
                  target={artifactTarget}
                  artifactId={block.artifactId}
                  name={block.name}
                  mimeType={block.mimeType}
                  size={block.size}
                  fromUser={message.role === "user"}
                />
              </div>
            );
          }
          if (block.kind === "text" && message.role === "user") {
            const targets = mentionTargets?.(block.text);
            return (
              <div
                key={i}
                className={cn(
                  "relative flex w-fit max-w-full justify-start [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap",
                  pointPanel && "items-end gap-1.5",
                )}
              >
                {i === firstTextIndex ? pointMark : null}
                <ChatBubble
                  speaker="user"
                  quoteMessageId={quoteMessageId}
                  tint={person?.bubble}
                  className={pointPanel ? "point-bubble" : undefined}
                >
                  {i === firstTextIndex ? quoteWells : null}
                  <FoldableText text={block.text}>
                    <LinkifiedText
                      parts={markdown?.parts(block.text)}
                      onOpenPage={openPage}
                      renderText={
                        targets?.length
                          ? (run) =>
                              splitMentionText(run, targets).map(({ text, target }, index) => {
                                if (!target) return text;
                                return (
                                  <UserMention
                                    key={index}
                                    target={target}
                                    text={text}
                                    onOpenBot={onOpenBot}
                                  />
                                );
                              })
                          : undefined
                      }
                    >
                      {block.text}
                    </LinkifiedText>
                  </FoldableText>
                </ChatBubble>
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "text") {
            return (
              <div
                key={i}
                className="relative flex w-fit max-w-full justify-start [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap"
              >
                <ChatBubble speaker="bot">
                  <div data-quote-message-id={quoteMessageId}>
                    <TypedMarkdown
                      text={block.text}
                      typeIn={arrivedLive}
                      renderMention={renderMention}
                      onOpenPage={openPage}
                    />
                  </div>
                </ChatBubble>
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "card") {
            return (
              <div key={i} className="flex justify-start">
                <div className="flex flex-col gap-2 rounded-2xl bg-muted px-5 py-4">
                  {block.lines.map((line) => (
                    <div key={line.k} className="flex items-baseline gap-2.5 text-body-lg">
                      <span className="text-success">✓</span>
                      <span className="font-semibold text-foreground">{line.k}</span>
                      <span className="text-muted-foreground">→</span>
                      <span>{line.v}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          if (block.kind === "ask") {
            return (
              <div
                key={i}
                className="relative w-fit min-w-0 max-w-full [@media(hover:none)]:w-full"
              >
                {block.outgoingDraft ? (
                  <LazyOutgoingDraftCard
                    block={block}
                    canAnswer={canAnswer && Boolean(message.runId)}
                    onAnswer={(answer, client) =>
                      client.threads.answer({
                        ...artifactTarget,
                        runId: message.runId!,
                        messageId: message.id,
                        answer,
                      })
                    }
                  />
                ) : (
                  <AskCard
                    block={block}
                    answerIsSeparate={separateAnswers?.has(block)}
                    canAnswer={canAnswer}
                    canDismiss={canDismiss}
                    onAnswer={(text, fields, remember) =>
                      onAnswer(message, text, fields, undefined, remember)
                    }
                    onDismiss={() => onAnswer(message, "", undefined, true)}
                    rpc={rpc}
                    onOpenAgentImport={onOpenAgentImport}
                    onOpenApprovalSettings={onOpenApprovalSettings}
                  />
                )}
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "cloud_agent") return <CloudAgentCard key={i} block={block} />;
          if (block.kind === "skill_draft") {
            return (
              <div key={`${i}:${block.skillId}`} className="flex justify-start">
                <ErrorBoundary fallback={<SectionLoadFailed />}>
                  <Suspense fallback={null}>
                    <SkillDraftCard
                      block={block}
                      onRefresh={onRefresh}
                      onAddRoutine={onAddRoutine}
                    />
                  </Suspense>
                </ErrorBoundary>
              </div>
            );
          }
          if (block.kind === "phone_call")
            return (
              <Suspense key={block.callId} fallback={null}>
                <PhoneCallCard block={block} />
              </Suspense>
            );
          if (block.kind === "computer") {
            return (
              <ComputerCard
                key={i}
                block={block}
                botId={message.botId}
                canRelease={canAnswer}
                runId={message.runId}
                onOpen={onOpenComputer}
                onRelease={onReleaseComputer}
              />
            );
          }
          return null;
        })}
        {replyAt ? (
          <StampTime at={replyAt} label={t`Replied at`} className="self-start text-label" />
        ) : null}
        {hoverAnchorIndex === -1 && !quotesOnly ? hoverActions : null}
      </ReplyReveal>
      {pageCards}
    </>
  );
});

/** A message's body, which rises in once when it takes over from the steps above it. */
function ReplyReveal({
  enabled,
  delay,
  className,
  children,
}: {
  enabled: boolean;
  delay: number;
  className: string;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [first] = useState({ enabled, delay });
  useLayoutEffect(() => {
    if (first.enabled && body.current) revealReply(body.current, first.delay);
  }, [first]);
  return (
    <div ref={body} className={className}>
      {children}
    </div>
  );
}

function UserMention({
  target,
  text,
  onOpenBot,
}: {
  target: UserMentionTarget;
  text: string;
  onOpenBot: (botId: string) => void;
}) {
  // Chromium inserts newlines around block and flex children when copying or quoting a selection.
  const chip =
    "inline-block max-w-full truncate rounded-full bg-current/15 px-1.5 align-middle font-medium select-text";
  const icon =
    "me-1 inline-block align-middle leading-none [&_div]:inline-block [&_img]:inline-block [&_svg]:inline-block";
  const label = <span dir="auto">{text}</span>;
  return target.kind === "bot" ? (
    <button
      type="button"
      className={cn(chip, "hover:bg-current/25")}
      onClick={() => onOpenBot(target.id)}
    >
      <BotAvatar
        className={icon}
        identity={target.id}
        color={target.color}
        avatarSet={target.avatarSet}
        size={15}
      />
      {label}
    </button>
  ) : (
    <span className={chip}>
      <Users aria-hidden="true" className={cn(icon, "size-4")} />
      {label}
    </span>
  );
}

/**
 * Reply text, typed out in a quick burst while it streams in, or once when a finished reply
 * arrives while the chat is open. Whether to type in is fixed when it first shows, so a reply
 * that has typed out never types again, and one that was still typing when it finished goes on.
 */
function TypedMarkdown({
  text,
  streaming = false,
  typeIn = false,
  renderMention,
  onOpenPage,
}: {
  text: string;
  streaming?: boolean;
  typeIn?: boolean;
} & Pick<ComponentProps<typeof ChatMarkdown>, "renderMention" | "onOpenPage">) {
  const typingEffect = typingEffectPreference.use();
  const [typesIn] = useState(typeIn || streaming);
  const shown = useTypedText(text, typingEffect && (streaming || typesIn));
  return (
    <ChatMarkdown
      streaming={streaming || shown.length < text.length}
      renderMention={renderMention}
      onOpenPage={onOpenPage}
    >
      {shown}
    </ChatMarkdown>
  );
}

const subscribeToNoRun = () => () => {};

/** The model's reasoning for a turn: small grey text, open by default, tap the heading to fold it (local addition). */
function ReasoningBlock({
  reasoning,
  live = false,
  latestRun,
}: {
  reasoning: string;
  live?: boolean;
  latestRun?: { threadId: string; runId: string };
}) {
  const thinking = useSyncExternalStore(
    latestRun ? webLogoAvatarActivity.subscribe : subscribeToNoRun,
    () => !!latestRun && webLogoAvatarActivity.isRunThinking(latestRun.threadId, latestRun.runId),
    () => false,
  );
  const { t } = useLingui();
  const show = reasoningPreference.use();
  const typingEffect = typingEffectPreference.use();
  const shown = useTypedText(reasoning, typingEffect && live);
  const [open, setOpen] = useState(true);
  const [copied, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  const box = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  // While it streams, follow the newest line unless the reader scrolled up.
  useEffect(() => {
    if (live && open && box.current && pinnedRef.current) {
      box.current.scrollTop = box.current.scrollHeight;
    }
  }, [shown, live, open]);
  if (!show) return null;
  return (
    <div className="group/reasoning w-full max-w-full" data-chat-part="reasoning">
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-chat-part-toggle
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1 rounded-md py-0.5 text-body-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
          <span>{live ? "Thinking…" : "Reasoning"}</span>
        </button>
        <button
          type="button"
          data-testid="reasoning-copy-button"
          aria-label={copied ? t`Copied` : t`Copy reasoning`}
          onClick={() => void copy(reasoning)}
          className="grid size-7 place-items-center rounded-md text-muted-foreground transition-opacity hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/reasoning:opacity-100"
        >
          {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
        </button>
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </div>
      {open ? (
        <div
          ref={box}
          dir="auto"
          data-chat-part-body
          data-reasoning-shimmer={thinking || undefined}
          onScroll={(event) => {
            const el = event.currentTarget;
            pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          className="mt-0.5 max-h-[50vh] overflow-y-auto border-s-2 border-border ps-3 text-body-sm leading-relaxed text-muted-foreground data-[reasoning-shimmer]:[&_.rk-chat-markdown>:last-child]:text-shimmer"
        >
          <ChatReasoningMarkdown>{shown}</ChatReasoningMarkdown>
        </div>
      ) : null}
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy reasoning`}
      />
    </div>
  );
}
