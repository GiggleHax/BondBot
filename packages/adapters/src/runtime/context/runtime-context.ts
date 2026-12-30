import { createHash } from "node:crypto";
import type { Api, Context, Message, Model } from "@earendil-works/pi-ai";
import type { AdapterContext, AgentRunRequest, AgentUsage } from "@rakazo/adapter-kit";
import { DEFAULT_CONTEXT_STRATEGY } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";
import {
  effectiveContextWindow,
  effectiveOutputReserve,
  operatorMaxTokens,
  resolveCompletionMaxTokens,
} from "../pi/pi-runtime-limits.js";
import { turnRetentionMs } from "../pi/usage/pi-cache-retention.js";
import { withoutThinkingFrom } from "../thinking-signatures.js";
import type { ContextProjectionEntry } from "./context-projection.js";
import {
  contextAccountScope,
  contextConnectionId,
  contextMessageHash,
  contextProjectionScope,
  projectContext,
  rememberContextProjection,
} from "./context-projection.js";
import {
  contextMessageText,
  imagePartCount,
  normalizedImageLimit,
  prepareToolResultPruning,
  pruneForRebuild,
  RECENT_TOOL_RESULTS_TO_KEEP,
  unreadToolResults,
} from "./context-pruning.js";
import type {
  CacheRequest,
  ContextBudget,
  ContextMessage,
  ContextSelectionOptions,
} from "./context-selection.js";
import {
  ContextBudgetError,
  ContextCacheTracker,
  estimateContextTokens,
  estimateMessageTokens,
  oncePerMessage,
  providerContextPrefix,
  selectContext,
} from "./context-selection.js";
import { CONVERSATION_START } from "./history-replay.prompt.js";
import { UNSHORTENED_TOOL_RESULTS, VERBATIM_TOOL_RESULTS } from "./replayed-tool-results.js";
import {
  HISTORY_NAVIGATION_LEAD,
  historySnapshotEntry,
  navigationSnapshotsPrompt,
  RECALLED_MEMORY_LEAD,
} from "./runtime-context.prompt.js";
import type { LastCacheRequest, Size, TurnCache, TurnDiagnostic } from "./turn-cache.js";
import {
  COMPACTED_LEAD,
  makeTurnCache,
  REBUILD_HEADROOM,
  REBUILD_MAX_STALE_IMAGES,
  REBUILD_MIN_SAVED_TOKENS,
  rebuildPaysOff,
  turnDigest,
  UNCACHED_REBUILD_MIN_SAVED_TOKENS,
  warmHistory,
} from "./turn-cache.js";

const openingUser = { role: "user" as const, content: CONVERSATION_START, timestamp: 0 };
const openingTokens = estimateContextTokens(openingUser);

function leadingUserInsertionIndex(messages: Message[]): number {
  const first = messages.findIndex((message) => message.role !== "system");
  return first >= 0 && messages[first]!.role !== "user" ? first : -1;
}

function openingCost(messages: Message[]): number {
  return leadingUserInsertionIndex(messages) === -1 ? 0 : openingTokens;
}

/** Some providers require the transcript to start with a user message after system messages. */
export function withLeadingUser(context: Context): Context {
  const index = leadingUserInsertionIndex(context.messages);
  if (index < 0) return context;
  return {
    ...context,
    messages: [...context.messages.slice(0, index), openingUser, ...context.messages.slice(index)],
  };
}

/**
 * Older results stay whole, newest first, up to this many tokens. Bounded apart from the model's
 * window so a large window does not mean re-sending every result on every call; a shortened one
 * keeps its recovery notice.
 */
const WHOLE_TOOL_RESULTS_MAX_TOKENS = 8_192;

const sharedCacheTracker = new ContextCacheTracker(() => Date.now());
/**
 * Where kept history may start: about one stored person's message in four, picked by its id, so
 * every request picks the same ones and the start moves only every few exchanges.
 */
function historyAnchor(message: ContextMessage): boolean {
  const id = (message as ContextMessage & OriginalMetadata).rakazoMessageId;
  return (
    message.role === "user" &&
    typeof id === "string" &&
    createHash("sha256").update(id).digest()[0]! % 4 === 0
  );
}

/** Short earlier history is kept whole, instead of snapshots, when it fits this many tokens. */
const SHORT_HISTORY_MAX_TOKENS = 16_384;
/** With snapshots, the latest messages are still replayed whole. */
const SNAPSHOT_RECENT_MESSAGES = 8;
const SNAPSHOT_CATALOG_MAX_ENTRIES = 64;
const SNAPSHOT_CATALOG_MAX_BYTES = 8192;
/** The context policy's tuning, part of the prompt version so a change shows up in run outcomes. */
export const CONTEXT_POLICY_SETTINGS = {
  defaultStrategy: DEFAULT_CONTEXT_STRATEGY,
  recentToolResultsToKeep: RECENT_TOOL_RESULTS_TO_KEEP,
  wholeToolResultsMaxTokens: WHOLE_TOOL_RESULTS_MAX_TOKENS,
  verbatimToolResults: [...VERBATIM_TOOL_RESULTS],
  unshortenedToolResults: [...UNSHORTENED_TOOL_RESULTS],
  rebuildMinSavedTokens: REBUILD_MIN_SAVED_TOKENS,
  rebuildMaxStaleImages: REBUILD_MAX_STALE_IMAGES,
  rebuildHeadroom: REBUILD_HEADROOM,
  uncachedRebuildMinSavedTokens: UNCACHED_REBUILD_MIN_SAVED_TOKENS,
  shortHistoryMaxTokens: SHORT_HISTORY_MAX_TOKENS,
  snapshotRecentMessages: SNAPSHOT_RECENT_MESSAGES,
  snapshotCatalogMaxEntries: SNAPSHOT_CATALOG_MAX_ENTRIES,
  snapshotCatalogMaxBytes: SNAPSHOT_CATALOG_MAX_BYTES,
} as const;
export interface Prepared {
  reusedTurn?: boolean;
  context: Context;
  cacheRequest: CacheRequest;
  navigation?: { message: Message; catalogIds: string[] };
  decision: RuntimeContextDecision;
}
/** What the run last sent: the source messages it came from and the exact messages sent. */
interface SentTranscript {
  head: string;
  systemPrompt?: string;
  tools?: Context["tools"];
  modelId: string;
  source: string[];
  sourceMessages: Message[];
  messages: Message[];
  projection: ContextProjectionEntry[];
  truncatedToolResults: number;
  /** Size of the transcript at the last rebuild, and calls appended to it since. */
  rebuiltTokens: number;
  rebuiltToolTokens: number;
  keptTokens: number;
  keptImages: number;
  appends: number;
  lastBuilt: Prepared;
}
interface OriginalMetadata {
  rakazoHistory?: boolean;
  rakazoMessageId?: string;
  rakazoCreatedAt?: string;
}
/**
 * Where the last `count` stored messages start. A reply replayed with its tool calls is several
 * messages sharing one id, and a window that starts inside it would orphan a tool result.
 */
function storedMessagesStart(messages: Message[], count: number): number {
  const id = (message: Message | undefined) =>
    (message as (Message & OriginalMetadata) | undefined)?.rakazoMessageId;
  let seen = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const current = id(messages[index]);
    if (current && current === id(messages[index - 1])) continue;
    seen += 1;
    if (seen === count) return index;
  }
  return 0;
}
export interface RuntimeContextDecision {
  strategy: AgentRunRequest["contextStrategy"];
  predictedCache: "likely-warm" | "likely-cold" | "unknown";
  estimatedInputTokens: number;
  droppedMessages: number;
  truncatedToolResults: number;
  observedReuse: boolean | null;
  turnReuse?: TurnDiagnostic;
}
/** Applies one shared free context policy immediately before every model call.
 * Original history is untrusted evidence. A cache hint can only retain authorized context.
 */
export function createRuntimeContextPolicy(
  request: AgentRunRequest,
  context?: Partial<AdapterContext>,
  options: {
    checkpointProof?: Pick<TurnCache, "count" | "digest" | "startedAt">;
    cacheTracker?: ContextCacheTracker;
    imageTokens?: ContextBudget["imageTokens"];
    credentialScope?: string;
    toolResultRecoveryNotice?: ContextSelectionOptions["toolResultRecoveryNotice"];
  } = {},
) {
  const cache = options.cacheTracker ?? sharedCacheTracker;
  const accountScope = contextAccountScope(request, context, options.credentialScope);
  let pending: CacheRequest | undefined;
  let pendingProjection:
    | { scope: string; entries: ContextProjectionEntry[]; model: Model<Api> }
    | undefined;
  let decision: RuntimeContextDecision | undefined;
  let metadataPresent = false;
  let warnedOutputClamp = false;
  /** The model's window, or the run's own context budget when that is smaller. */
  function windowOf(model: Model<Api>): number {
    const window = request.model.contextWindow ?? model.contextWindow;
    return effectiveContextWindow(window, request.contextBudgetTokens);
  }
  function outputReserve(model: Model<Api>): number {
    const contextWindow = windowOf(model);
    const configuredMaxTokens = resolveCompletionMaxTokens(
      model.maxTokens,
      request.model.maxTokens,
      undefined,
      model.reasoning,
      undefined,
      operatorMaxTokens(model),
    );
    const reserve = effectiveOutputReserve(contextWindow, configuredMaxTokens);
    if (reserve < configuredMaxTokens && !warnedOutputClamp) {
      warnedOutputClamp = true;
      getLogger().warn("Model output limit clamped to preserve context room", {
        configuredMaxTokens: request.model.maxTokens ?? configuredMaxTokens,
        effectiveMaxTokens: reserve,
        contextWindow,
      });
    }
    return reserve;
  }
  let sent: SentTranscript | undefined;
  let sizes = new WeakMap<Message[], Size>();
  let lastRequest: LastCacheRequest | undefined;

  // Only remember shortening actually sent, never speculative rebuild candidates.
  const shortenedResults = new Map<string, Message>();
  const hash = oncePerMessage(contextMessageHash);
  // An estimate scans every character, so a long run must not repeat it for each model call.
  const messageTokens = oncePerMessage((message: ContextMessage) =>
    estimateMessageTokens(message, options.imageTokens),
  );
  const historyById = new Map(
    request.history.filter((message) => message.id).map((message) => [message.id!, message]),
  );
  function original(message: Message) {
    const metadata = message as Message & OriginalMetadata;
    if (metadata.rakazoMessageId) return historyById.get(metadata.rakazoMessageId);
    if (metadataPresent && !metadata.rakazoHistory) return undefined;
    const content = contextMessageText(message);
    // Older persisted checkpoints replay own replies as user text "Assistant: ...".
    return request.history.find(
      (stored) =>
        content === stored.content ||
        (stored.role === "assistant" && content === `Assistant: ${stored.content}`),
    );
  }
  function navigation(ids: string[]): Message | undefined {
    const stored = ids.map((id) => historyById.get(id));
    if (stored.some((item) => !item)) return;
    return {
      role: "user",
      timestamp: 0,
      content: navigationSnapshotsPrompt(stored.map((item) => item!)),
    };
  }
  /** The run's context built from scratch: history selection, pruning and shortening. */
  function rebuild(
    source: Context,
    model: Model<Api>,
    reserve: number,
    modelWindow = windowOf(model),
    reserveOpening = false,
  ): Prepared {
    const pruned = pruneForRebuild(source.messages, request.model.maxImagesPerPrompt);
    const ctx = pruned === source.messages ? source : { ...source, messages: pruned };
    const standaloneHistoryFallback =
      request.contextStrategy === undefined &&
      (!request.executeTool ||
        !["read_history", "search_history"].every((name) =>
          request.tools.some((tool) => tool.name === name),
        ));
    // An explicitly declared cache window opts this connection into prefix reuse.
    // Without history retrieval, preserve fitting originals instead of replacing
    // them with cold snapshots the caller cannot follow back to the source.
    // Unknown/disabled caches retain the default; explicit overrides still win.
    const retention = request.model.cacheCapabilities?.retentionMs;
    const strategy =
      // A restored turn must fit even when the unbounded diagnostic baseline was selected.
      (request.turnCheckpoint && request.contextStrategy === "current"
        ? DEFAULT_CONTEXT_STRATEGY
        : request.contextStrategy) ??
      (!standaloneHistoryFallback &&
      request.model.cacheCapabilities?.retentionMode !== "none" &&
      typeof retention === "number" &&
      Number.isFinite(retention) &&
      retention > 0
        ? "cache-aware"
        : DEFAULT_CONTEXT_STRATEGY);
    metadataPresent = ctx.messages.some((message) =>
      Boolean((message as Message & OriginalMetadata).rakazoHistory),
    );
    const fullPrefix = providerContextPrefix(ctx.systemPrompt ?? "", ctx.tools ?? [], ctx.messages);
    const cacheRequest: CacheRequest = cache.stamp({
      accountScope,
      connectionId: contextConnectionId(model),
      modelId: model.id,
      prefix: fullPrefix,
      prefixTokens: estimateContextTokens(fullPrefix, options.imageTokens),
      capabilities: request.model.cacheCapabilities,
    });
    let predictedCache = cache.predict(cacheRequest);
    // Routine assembly already selects a bounded history of owner turns and prior results.
    const { recentRoutineHistory } = request;
    // A checkpoint may contain the only copy of the navigation catalog. It remains optional
    // if the live turn needs the space, just like a catalog built from the original messages.
    const restoredNavigation = request.turnCheckpoint
      ? ctx.messages.find(
          (message) =>
            message.role === "user" &&
            message.timestamp === 0 &&
            typeof message.content === "string" &&
            message.content !== request.prompt &&
            message.content.startsWith(HISTORY_NAVIGATION_LEAD) &&
            !("rakazoHistory" in message),
        )
      : undefined;
    let projected: ReturnType<typeof projectContext>;
    if (
      !restoredNavigation &&
      !recentRoutineHistory &&
      strategy === "cache-aware" &&
      predictedCache !== "likely-warm"
    ) {
      const candidate = projectContext(
        contextProjectionScope(accountScope, model),
        ctx.messages,
        navigation,
      );
      if (candidate) {
        const prefix = providerContextPrefix(
          ctx.systemPrompt ?? "",
          ctx.tools ?? [],
          candidate.messages,
        );
        const prediction = cache.predict({
          ...cacheRequest,
          prefix,
          prefixTokens: estimateContextTokens(prefix, options.imageTokens),
        });
        if (prediction === "likely-warm") {
          projected = candidate;
          predictedCache = prediction;
        }
      }
    }
    if (strategy === "current") {
      return {
        context: ctx,
        cacheRequest,
        decision: {
          strategy,
          predictedCache,
          estimatedInputTokens: cacheRequest.prefixTokens + openingCost(ctx.messages),
          droppedMessages: 0,
          truncatedToolResults: 0,
          observedReuse: null,
        },
      };
    }
    // Metadata distinguishes repeated historical requests from the live request.
    let messages = (projected?.messages ?? ctx.messages).map(
      (message) => shortenedResults.get(hash(message)) ?? message,
    );
    let navigationMessage = projected?.navigation ?? restoredNavigation;
    let currentIndex = messages.findIndex(
      (message) =>
        message.role === "user" &&
        message !== navigationMessage &&
        !(message as Message & OriginalMetadata).rakazoHistory &&
        !original(message),
    );
    if (currentIndex < 0)
      currentIndex = messages.findLastIndex((message) => message.role === "user");
    if (currentIndex < 0) currentIndex = 0;
    const currentMessage = messages[currentIndex];
    // Steering, follow-ups and finished shells arrive as user messages during the
    // run. Give each its own exchange so it does not push older history out:
    // a moved first message rewrites the provider's whole cached prefix.
    const laterUserMessages = messages
      .slice(currentIndex + 1)
      .filter((message) => message.role === "user").length;
    let protectedIndexes = messages.flatMap((message, index) =>
      message.role === "system" ||
      message === restoredNavigation ||
      (index >= currentIndex && message.role === "user")
        ? [index]
        : [],
    );
    const fixed =
      estimateContextTokens(ctx.systemPrompt ?? "") +
      estimateContextTokens(ctx.tools ?? []) +
      (reserveOpening ? openingTokens : 0);
    // Recent history and navigation have their own bounds. Active tool progress
    // uses the model budget, less the headroom a window-forced rebuild leaves.
    const contextWindow = modelWindow;
    let catalogIds = projected?.catalogIds ?? [];
    const budget = {
      contextWindow,
      outputReserve: reserve,
      systemPrompt: ctx.systemPrompt ?? "",
      tools: ctx.tools ?? [],
      imageTokens: options.imageTokens,
      ...(reserveOpening ? { extraContext: openingUser } : {}),
      fixedTokens: fixed,
    };
    const useSnapshots =
      !restoredNavigation &&
      !recentRoutineHistory &&
      (strategy === "snapshots" ||
        (strategy === "cache-aware" && predictedCache !== "likely-warm"));
    const historical = messages.slice(0, currentIndex);
    const historicalContent = historical.filter((message) => message.role !== "system");
    const historyBudget = Math.max(0, Math.floor((contextWindow - reserve - fixed) / 4));
    const shortHistoryAllowance = Math.min(SHORT_HISTORY_MAX_TOKENS, historyBudget);
    // Short originals can cost less than another lookup. Retain them when their
    // complete estimated payload fits a bounded share of the resolved window.
    const retainShortHistory =
      useSnapshots &&
      estimateContextTokens(
        providerContextPrefix("", [], historicalContent),
        options.imageTokens,
      ) <= shortHistoryAllowance;
    if (useSnapshots && !retainShortHistory) {
      const recentStart = storedMessagesStart(historical, SNAPSHOT_RECENT_MESSAGES);
      const old = historical.slice(0, recentStart);
      let catalog = "";
      const maximum = Math.min(SNAPSHOT_CATALOG_MAX_BYTES, historyBudget);
      catalogIds = [];
      for (const message of old.slice(-SNAPSHOT_CATALOG_MAX_ENTRIES).reverse()) {
        const stored = original(message);
        // A reply replayed with its tool calls spans several messages; list it once.
        if (!stored?.id || catalogIds.includes(stored.id)) continue;
        const entry = historySnapshotEntry(stored);
        if (Buffer.byteLength(entry + catalog, "utf8") > maximum) break;
        catalog = entry + catalog;
        catalogIds.unshift(stored.id);
      }
      const earlierSystem = historical
        .slice(0, recentStart)
        .filter((message) => message.role === "system");
      messages = [
        ...earlierSystem,
        ...historical.slice(recentStart),
        ...messages.slice(currentIndex),
      ];
      protectedIndexes = messages.flatMap((message, index) =>
        message.role === "system" ||
        (index >= earlierSystem.length + historical.length - recentStart && message.role === "user")
          ? [index]
          : [],
      );
      if (catalog) {
        const catalogMessage = navigation(catalogIds)!;
        // Include the bounded catalog only if required content leaves room for it.
        const required = protectedIndexes.map((index) => messages[index]!);
        if (
          fixed +
            estimateContextTokens(required, options.imageTokens) +
            estimateContextTokens(catalogMessage) <
          contextWindow - reserve
        ) {
          const insertIndex = messages[0]?.role === "system" ? 1 : 0;
          messages.splice(insertIndex, 0, catalogMessage);
          navigationMessage = catalogMessage;
          protectedIndexes = [
            insertIndex,
            ...protectedIndexes.map((index) => index + Number(index >= insertIndex)),
          ];
        }
      }
    }
    const summaries = ctx.messages.filter(
      (message) =>
        (message as Message & OriginalMetadata).rakazoHistory &&
        !(message as Message & OriginalMetadata).rakazoMessageId &&
        (contextMessageText(message).startsWith(COMPACTED_LEAD) ||
          contextMessageText(message).startsWith(`${RECALLED_MEMORY_LEAD} `)),
    );
    for (const summary of summaries) {
      const required = protectedIndexes.map((index) => messages[index]!);
      if (
        fixed +
          estimateContextTokens(required, options.imageTokens) +
          estimateContextTokens(summary, options.imageTokens) >=
        contextWindow - reserve
      )
        continue;
      if (!messages.includes(summary)) {
        const insertIndex = messages[0]?.role === "system" ? 1 : 0;
        messages.splice(insertIndex, 0, summary);
        protectedIndexes = protectedIndexes.map((index) => index + Number(index >= insertIndex));
        if (currentIndex >= insertIndex) currentIndex += 1;
      }
      protectedIndexes.push(messages.indexOf(summary));
    }
    // Completed loop steps remain useful task state even when their verbose
    // evidence is old. Keep the protocol and controls so dropping large bodies
    // does not make the agent restart work it has already completed.
    const shortenOlderResults = prepareToolResultPruning(messages, {
      // Leave room for conversation in addition to the separately reserved output.
      wholeResultAllowance: Math.min(
        WHOLE_TOOL_RESULTS_MAX_TOKENS,
        Math.max(0, (contextWindow - reserve - fixed) * (1 - REBUILD_HEADROOM)),
      ),
      estimateMessage: messageTokens,
      verbatimMcpServers: request.verbatimMcpServers,
      toolResultRecoveryNotice: options.toolResultRecoveryNotice,
    });
    const selectionOptions = {
      budget,
      messageTokens,
      strategy,
      protectedIndexes,
      leadingUserTokens: reserveOpening ? 0 : openingTokens,
      verbatimMcpServers: request.verbatimMcpServers,
      toolResultRecoveryNotice: options.toolResultRecoveryNotice,
      cacheWarmth: predictedCache,
      recentExchanges:
        recentRoutineHistory || retainShortHistory || standaloneHistoryFallback
          ? messages.length
          : 8 + laterUserMessages,
      notAnExchange: (message: ContextMessage) =>
        message === restoredNavigation ||
        contextMessageText(message as Message).startsWith(`${RECALLED_MEMORY_LEAD} `),
      // Eight exchanges is a floor: a request often depends on a decision made before them
      // without sounding like a question about the past, so the bot never thinks to search.
      ...(strategy === "retrieval"
        ? {
            earlier: { before: currentIndex, tokens: shortHistoryAllowance, anchor: historyAnchor },
          }
        : {}),
    };
    const navigationIndex = navigationMessage ? messages.indexOf(navigationMessage) : -1;
    const selectForTurn = (history: Message[]) => {
      if (!protectedIndexes.includes(navigationIndex))
        return selectContext(history, selectionOptions);
      try {
        return selectContext(history, { ...selectionOptions, truncateToolResults: false });
      } catch (error) {
        if (!(error instanceof ContextBudgetError)) throw error;
        // The catalog is recoverable through history tools. Release it before shortening
        // evidence from the latest tool step.
        return selectContext(history, {
          ...selectionOptions,
          protectedIndexes: protectedIndexes.filter((index) => index !== navigationIndex),
        });
      }
    };
    const retained = shortenOlderResults(true);
    let selected: ReturnType<typeof selectContext<Message>> | undefined;
    try {
      // Measure the context selection actually keeps, not history it will discard.
      // Whole recent results must not crowd out any progress from the current run.
      const candidate = selectContext(retained, {
        ...selectionOptions,
        truncateToolResults: false,
      });
      const kept = new Set(candidate.messages);
      const activeStart = currentMessage ? retained.indexOf(currentMessage) : 0;
      if (retained.slice(activeStart).every((message) => kept.has(message))) {
        selected = candidate;
        if (sent) {
          const fallback = selectForTurn(shortenOlderResults(false));
          // Whole results must not evict an otherwise stable prefix: signed thinking
          // before the first shortened result still depends on that history.
          if (
            firstChange(sent.messages, candidate.messages) <
            firstChange(sent.messages, fallback.messages)
          )
            selected = fallback;
        }
      }
    } catch (error) {
      if (!(error instanceof ContextBudgetError)) throw error;
    }
    selected ??= selectForTurn(shortenOlderResults(false));
    const opening = openingCost(selected.messages);
    const inputTokens =
      selected.estimatedInputTokens + opening - (reserveOpening ? openingTokens : 0);
    // Selection can drop the first user turn and expose an assistant reply at the start.
    // Reserve the inserted opener and repeat selection only if it would exceed the window.
    if (!reserveOpening && opening > 0 && inputTokens + reserve > contextWindow)
      return rebuild(source, model, reserve, modelWindow, true);
    const shortenedStructuredResults = selected.messages.filter((message) => {
      if (message.role !== "toolResult") return false;
      const content = contextMessageText(message);
      const notice = options.toolResultRecoveryNotice?.(message.toolCallId);
      if (notice && content.startsWith(notice)) return true;
      try {
        return JSON.parse(content)?.contextTruncated === true;
      } catch {
        return false;
      }
    }).length;
    return {
      context: { ...ctx, messages: selected.messages },
      cacheRequest,
      ...(navigationMessage && catalogIds.length
        ? { navigation: { message: navigationMessage, catalogIds } }
        : {}),
      decision: {
        strategy,
        predictedCache,
        estimatedInputTokens: inputTokens,
        droppedMessages: Math.max(0, ctx.messages.length - selected.messages.length),
        truncatedToolResults: Math.max(selected.truncatedToolResults, shortenedStructuredResults),
        observedReuse: null,
      },
    };
  }
  /** Records the context about to be sent for cache prediction and cross-run reuse. */
  function commit(
    context: Context,
    built: Prepared,
    projection: ContextProjectionEntry[],
    model: Model<Api>,
    fields: Partial<Pick<RuntimeContextDecision, "droppedMessages" | "truncatedToolResults">> = {},
  ): Context {
    const prefix = providerContextPrefix(
      context.systemPrompt ?? "",
      context.tools ?? [],
      context.messages,
    );
    const prefixTokens =
      context === built.context
        ? built.decision.estimatedInputTokens
        : measure(context, context.messages).tokens;
    pending = { ...built.cacheRequest, prefix, prefixTokens };
    lastRequest = undefined;
    pendingProjection = {
      scope: contextProjectionScope(accountScope, model),
      entries: projection,
      model,
    };
    decision = {
      ...built.decision,
      ...fields,
      predictedCache:
        built.reusedTurn && context === built.context ? "likely-warm" : cache.predict(pending),
      estimatedInputTokens: prefixTokens,
    };
    return context;
  }
  function measure(ctx: Context, messages: Message[]): Size {
    const known = sizes.get(messages);
    if (known) return known;
    const size = {
      tokens:
        estimateContextTokens(
          providerContextPrefix(ctx.systemPrompt ?? "", ctx.tools ?? [], messages),
          options.imageTokens,
        ) + openingCost(messages),
      images: messages.reduce((count, message) => count + imagePartCount(message), 0),
    };
    sizes.set(messages, size);
    return size;
  }
  function commitAppend(
    ctx: Context,
    model: Model<Api>,
    previous: SentTranscript,
    update: { messages: Message[]; hashes: string[]; size: Size; built?: Prepared },
  ): Context {
    const { messages, hashes, size, built } = update;
    const projection = [...previous.projection, ...hashes.map((hash) => ({ hash }))];
    sent = {
      ...previous,
      systemPrompt: ctx.systemPrompt,
      tools: ctx.tools,
      modelId: model.id,
      source: [...previous.source, ...hashes],
      sourceMessages: [...ctx.messages],
      messages,
      projection,
      keptTokens: size.tokens,
      keptImages: size.images,
      appends: previous.appends + 1,
      lastBuilt: built ?? previous.lastBuilt,
    };
    const prepared = built ?? {
      ...previous.lastBuilt,
      // The turn's opening decision was reported with its first request; an append makes none.
      decision: { ...previous.lastBuilt.decision, turnReuse: undefined },
      cacheRequest: cache.stamp({ ...previous.lastBuilt.cacheRequest }),
    };
    return commit({ ...ctx, messages }, prepared, projection, model, {
      droppedMessages: Math.max(0, ctx.messages.length - messages.length),
      truncatedToolResults: previous.truncatedToolResults,
    });
  }
  /** A rebuild that leaves part of the window free, or none when the run needs all of it. */
  function rebuildWithHeadroom(
    ctx: Context,
    model: Model<Api>,
    reserve: number,
  ): Prepared | undefined {
    const window = windowOf(model);
    try {
      return rebuild(
        ctx,
        model,
        reserve,
        reserve + Math.floor((window - reserve) * (1 - REBUILD_HEADROOM)),
      );
    } catch (error) {
      if (error instanceof ContextBudgetError) return undefined;
      throw error;
    }
  }
  function firstChange(before: Message[], after: Message[]): number {
    const length = Math.min(before.length, after.length);
    for (let index = 0; index < length; index++) {
      if (hash(before[index]!) !== hash(after[index]!)) return index;
    }
    return length;
  }
  return {
    /**
     * Each model call in a run gets the transcript the previous call was sent, byte for byte,
     * followed by whatever the run appended since. Rewriting an earlier message breaks the
     * provider's cached prefix and invalidates every later signed thinking block, which
     * providers that bind reasoning to its conversation reject. The context is rebuilt only when
     * that fixes a limit the appended transcript breaks (the model's window or image limit) or
     * when rebuildPaysOff; thinking from the first rewritten message on is then dropped.
     */
    prepareContext(ctx: Context, model: Model<Api>, maxOutputTokens?: number): Context {
      // Sizes hold for one call's instructions and tools; the caller may grow its array later.
      sizes = new WeakMap();
      const reserve = maxOutputTokens ?? outputReserve(model);
      const previous = sent;
      const systemPrompt = ctx.systemPrompt ?? "";
      const tools = ctx.tools;
      const sameHeadIdentity =
        previous !== undefined &&
        (previous.systemPrompt ?? "") === systemPrompt &&
        previous.tools === tools;
      const head = sameHeadIdentity
        ? previous.head
        : createHash("sha256")
            .update(JSON.stringify([systemPrompt, tools ?? []]))
            .digest("hex");
      const headMatches = previous !== undefined && previous.head === head;
      let prefixMatches = false;
      if (headMatches && previous.source.length <= ctx.messages.length) {
        prefixMatches = true;
        for (let i = 0; i < previous.source.length; i += 1) {
          if (
            ctx.messages[i] !== previous.sourceMessages[i] &&
            hash(ctx.messages[i]!) !== previous.source[i]
          ) {
            prefixMatches = false;
            break;
          }
        }
      }
      const available = windowOf(model) - reserve;
      const imageLimit = normalizedImageLimit(request.model.maxImagesPerPrompt);
      const retention = turnRetentionMs(model, request.model.cacheCapabilities);
      const deltaMessages =
        previous && prefixMatches ? ctx.messages.slice(previous.source.length) : undefined;
      // Incremental append-only fast path: skip full rebuild() and SHA-256 hashing of old messages
      // whenever tracked token/image/staleness bounds guarantee neither limits nor rebuildPaysOff trigger.
      if (previous && deltaMessages && previous.modelId === model.id) {
        const stamped = cache.stamp({ ...previous.lastBuilt.cacheRequest });
        const expired =
          retention !== undefined &&
          lastRequest !== undefined &&
          stamped.startedAt !== undefined &&
          stamped.startedAt - lastRequest.startedAt >= retention;
        const deltaTokens =
          deltaMessages.length === 0
            ? 0
            : estimateContextTokens(
                providerContextPrefix("", [], deltaMessages),
                options.imageTokens,
              );
        const deltaImages = deltaMessages.reduce(
          (count, message) => count + imagePartCount(message),
          0,
        );
        const keptTokens = previous.keptTokens + deltaTokens;
        const keptImages = previous.keptImages + deltaImages;
        const staleThreshold =
          retention === 0 || expired ? UNCACHED_REBUILD_MIN_SAVED_TOKENS : REBUILD_MIN_SAVED_TOKENS;
        const maxPossibleStaleTokens =
          previous.rebuiltToolTokens + Math.max(0, keptTokens - previous.rebuiltTokens);
        const withinTokenBudget = keptTokens <= available;
        const withinImageBudget = imageLimit === undefined || keptImages <= imageLimit;
        const belowStaleThresholds =
          maxPossibleStaleTokens < staleThreshold && keptImages < REBUILD_MAX_STALE_IMAGES;
        if (withinTokenBudget && withinImageBudget && belowStaleThresholds) {
          return commitAppend(ctx, model, previous, {
            messages: [...previous.messages, ...deltaMessages],
            hashes: deltaMessages.map(hash),
            size: { tokens: keptTokens, images: keptImages },
          });
        }
      }
      let built = rebuild(ctx, model, reserve);
      if (!previous) {
        const candidate = warmHistory(request, ctx, model, built, {
          checkpointProof: options.checkpointProof,
          head,
          available,
          hash,
          measure,
          recoveryNotice: options.toolResultRecoveryNotice,
          firstChange,
        });
        if ("reason" in candidate) built.decision.turnReuse = candidate;
        else built = candidate;
      }
      const appended =
        previous && deltaMessages ? [...previous.messages, ...deltaMessages] : undefined;
      if (previous && appended && deltaMessages) {
        const expired =
          retention !== undefined &&
          lastRequest !== undefined &&
          built.cacheRequest.startedAt !== undefined &&
          built.cacheRequest.startedAt - lastRequest.startedAt >= retention;
        const overTokens = (size: Size) => size.tokens > available;
        const overImages = (size: Size) => imageLimit !== undefined && size.images > imageLimit;
        const kept = measure(ctx, appended);
        const fresh = measure(ctx, built.context.messages);
        const unchanged = firstChange(appended, built.context.messages);
        // Each limit is enforced on its own: a rebuild that fixes the image count is still
        // taken when the text stays too large for the window, and the other way round.
        if (overTokens(kept) && !overTokens(fresh)) {
          const smaller = rebuildWithHeadroom(ctx, model, reserve);
          if (smaller) {
            const before = unreadToolResults(built.context.messages);
            const after = unreadToolResults(smaller.context.messages);
            // Extra room for the next step must not shorten evidence the model has yet to read.
            if (before.length === after.length && firstChange(before, after) === before.length)
              built = smaller;
          }
        } else if (
          !(overImages(kept) && !overImages(fresh)) &&
          (overTokens(kept) ||
            overImages(kept) ||
            !rebuildPaysOff(
              kept,
              fresh,
              // Weighed only against at least this much stale content.
              kept.tokens - fresh.tokens < REBUILD_MIN_SAVED_TOKENS
                ? 0
                : fresh.tokens - measure(ctx, built.context.messages.slice(0, unchanged)).tokens,
              previous.rebuiltTokens,
              previous.appends,
              retention === 0 || expired,
            ))
        ) {
          return commitAppend(ctx, model, previous, {
            messages: appended,
            hashes: deltaMessages.map(hash),
            size: kept,
            built,
          });
        }
      }
      const messages = previous
        ? withoutThinkingFrom(
            built.context.messages,
            previous.head === head
              ? firstChange(appended ?? previous.messages, built.context.messages)
              : 0,
          )
        : request.turnCheckpoint
          ? withoutThinkingFrom(
              built.context.messages,
              firstChange(ctx.messages, built.context.messages),
            )
          : built.context.messages;
      const projection = messages.map((message) => ({
        hash: hash(message),
        ...(message === built.navigation?.message
          ? { catalogIds: built.navigation.catalogIds }
          : {}),
      }));
      const originalResults = new Map(
        ctx.messages.flatMap((message) =>
          message.role === "toolResult" ? [[message.toolCallId, message] as const] : [],
        ),
      );
      for (const message of messages) {
        if (message.role !== "toolResult") continue;
        const original = originalResults.get(message.toolCallId);
        if (original && contextMessageText(message).length < contextMessageText(original).length) {
          shortenedResults.set(hash(original), message);
        }
      }
      const rebuiltSize = measure(ctx, messages);
      const rebuiltToolTokens = messages.reduce(
        (sum, message) => sum + (message.role === "toolResult" ? messageTokens(message) : 0),
        0,
      );
      sent = {
        head,
        systemPrompt: ctx.systemPrompt,
        tools: ctx.tools,
        modelId: model.id,
        source:
          previous && deltaMessages
            ? [...previous.source, ...deltaMessages.map(hash)]
            : ctx.messages.map(hash),
        sourceMessages: [...ctx.messages],
        // A copy, so a caller that later grows the array it passed in cannot change the record.
        messages: [...messages],
        projection,
        truncatedToolResults: built.decision.truncatedToolResults,
        rebuiltTokens: rebuiltSize.tokens,
        rebuiltToolTokens,
        keptTokens: rebuiltSize.tokens,
        keptImages: rebuiltSize.images,
        appends: 0,
        lastBuilt: built,
      };
      return commit(
        messages === built.context.messages ? built.context : { ...built.context, messages },
        built,
        projection,
        model,
      );
    },
    onUsage(usage: AgentUsage | null | undefined, upstream?: LastCacheRequest["upstream"]) {
      if (!pending) return;
      const values = [
        usage?.inputTokens,
        usage?.outputTokens,
        usage?.cacheReadTokens,
        usage?.cacheWriteTokens,
        usage?.totalTokens,
      ];
      if (!values.some((value) => typeof value === "number" && Number.isFinite(value))) {
        pending = undefined;
        pendingProjection = undefined;
        return;
      }
      const pendingModel = pendingProjection?.model;
      if (
        pendingModel &&
        pending.startedAt !== undefined &&
        pending.prefixTokens >= (request.model.cacheCapabilities?.minimumTokens ?? 0)
      ) {
        const retention = turnRetentionMs(pendingModel, request.model.cacheCapabilities);
        const observedCache =
          (usage?.cacheReadTokens ?? 0) > 0 || (usage?.cacheWriteTokens ?? 0) > 0;
        if (retention === undefined ? observedCache : retention > 0)
          lastRequest = {
            model: pendingModel,
            upstream,
            startedAt: pending.startedAt,
            inputTokens:
              usage?.inputTokens != null && usage.cacheReadTokens != null
                ? usage.inputTokens + usage.cacheReadTokens + (usage.cacheWriteTokens ?? 0)
                : undefined,
          };
      }
      const observation = cache.record(pending, usage?.cacheReadTokens);
      if (decision) decision.observedReuse = observation.observedReuse;
      pending = undefined;
      if (pendingProjection) {
        rememberContextProjection(pendingProjection.scope, pendingProjection.entries);
        pendingProjection = undefined;
      }
    },
    checkpointProof() {
      if (!lastRequest || !sent?.messages.length) return;
      return {
        count: sent.messages.length,
        startedAt: lastRequest.startedAt,
        digest: turnDigest(request.model, lastRequest.model, sent.head, sent.messages.map(hash)),
      };
    },
    turnCache(): TurnCache | undefined {
      if (!lastRequest || !sent?.messages.length) return;
      return makeTurnCache(request, lastRequest, sent, hash, shortenedResults.values());
    },
    remainingInputTokens(model: Model<Api>, outputTokens?: number) {
      return decision
        ? windowOf(model) - (outputTokens ?? outputReserve(model)) - decision.estimatedInputTokens
        : 0;
    },
    getDecision(): RuntimeContextDecision | undefined {
      return decision ? { ...decision } : undefined;
    },
  };
}
