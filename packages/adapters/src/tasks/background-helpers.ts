import type { MessageBlock } from "@rakazo/contracts";
import { canonicalPiProviderId, MCP_APP_MIME_TYPE, ThinkingLevelSchema } from "@rakazo/contracts";
import {
  ACTIVE_RUN_STATUSES,
  BACKGROUND_HELPER_TRIGGER,
  HELPER_RESULT_TRIGGER,
  isApprovalAskBlock,
  isConversationalRun,
  QUEUE_HOLDING_RUN_STATUSES,
  STOPPED_HELPER_RESULT,
} from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import {
  appendEventInTransaction,
  assertRunCanWriteHistory,
  changeMessageBlocks,
  createThreadMessageInTransaction,
  loadRunSourceAttachmentMessages,
  storedMessageBlocks,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { withoutDeclinedModels } from "../models/model-ai-recipient.js";
import { resolveModelChoice } from "../models/model-choice.js";
import {
  PINNED_PROVIDER_NOT_CONNECTED,
  validateBotModelChange,
} from "../models/model-selection.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { chatResourceScope } from "../runs/assembly/run-context.js";
import { runLeaseFor } from "../runs/assembly/run-messages.js";
import type { ExecutorDeps } from "../runs/executor/executor-deps.js";
import { fleetPrepareDeps } from "../runs/turn/run-model.js";
import { wakeRun } from "../runs/wakeups/wake-run.js";
import { listPiCatalog } from "../runtime/pi/models/pi-models.js";
import { helperResultText, maxParallelSubagents } from "../runtime/pi/tools/pi-runtime-subagent.js";
import {
  backgroundHelperLimitNote,
  coalescedResultPrompt,
  HELPER_MODEL_DECLINED,
  helperPrompt,
  resultPrompt,
  SUBAGENT_DELEGATION_UNAVAILABLE,
  startedNote,
} from "./background-helpers.prompt.js";

const RESULT_LIMIT = 12_000;
const DEFAULT_FANIN_DEADLINE_MS = 30_000;

function helperFanInDeadlineMs(): number {
  const raw = Number(process.env.HELPER_FANIN_DEADLINE_MS?.trim() || DEFAULT_FANIN_DEADLINE_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_FANIN_DEADLINE_MS;
}

const pendingBatchTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * A helper works unattended through one long turn, so nothing else bounds it: no person ends it,
 * and a model with a large window would carry every tool result whole until that window fills.
 */
export const HELPER_RUN_LIMITS = { contextBudgetTokens: 128_000, wrapUpAfterToolCalls: 60 };

// Stop only settles a card, so it brings no job queue.
type HelperDeps = Pick<ExecutorDeps, "prisma"> & {
  events: Pick<ExecutorDeps["events"], "notify">;
  jobs?: ExecutorDeps["jobs"];
};
type HelperBlock = Extract<MessageBlock, { kind: "subagent" }>;

/** Delegation has one behavior in every conversation, without recursive result chains. */
export function backgroundHelpersAllowed(turn: { trigger: string }): boolean {
  return turn.trigger !== HELPER_RESULT_TRIGGER && isConversationalRun(turn.trigger);
}

/** A run that cannot start helpers is not offered them, and only one that talks can stop them. */
export function helperToolAllowed(tool: string, trigger: string): boolean {
  if (tool === "run_subagent") return backgroundHelpersAllowed({ trigger });
  return tool !== "stop_subagent" || isConversationalRun(trigger);
}

/** A catalog provider id, including the stored Azure alias. Display labels are not ids. */
function isCatalogProviderId(provider: string): boolean {
  const canonical = canonicalPiProviderId(provider);
  return listPiCatalog().some((entry) => entry.provider === canonical);
}

/**
 * Resolve a caller-supplied pair before a helper exists. The model id is the query, and a
 * `provider/id` string matches the catalog. The provider filter is only a catalog id: a display
 * label would match no connection and then be returned unchanged.
 */
async function resolveHelperModelPin(
  ctx: RunContext,
  modelProvider: string,
  modelId: string,
): Promise<{ provider: string; model: string } | { error: string }> {
  const prepared = await fleetPrepareDeps(ctx.deps, {
    userId: ctx.run.userId,
    spaceId: ctx.run.spaceId,
  });
  const deps = { prisma: prepared.prisma, ...prepared.modelChange };
  const scope = { userId: ctx.run.userId, spaceId: ctx.run.spaceId };
  const chosen = await resolveModelChoice(deps, scope, {
    model: modelId,
    ...(isCatalogProviderId(modelProvider) ? { provider: modelProvider } : {}),
  });
  if (!chosen.ok) return { error: chosen.error };
  const validated = await validateBotModelChange(deps, {
    ...scope,
    provider: chosen.provider,
    model: chosen.model,
  });
  if (!validated.ok) return { error: validated.error };
  if (!validated.provider || !validated.model) return { error: PINNED_PROVIDER_NOT_CONNECTED };
  const choice = { provider: validated.provider, modelId: validated.model };
  if (!(await withoutDeclinedModels(ctx.deps, scope, [choice])).length)
    return { error: HELPER_MODEL_DECLINED };
  return { provider: validated.provider, model: validated.model };
}

export async function startBackgroundHelper(
  ctx: RunContext,
  input: {
    name: string;
    task: string;
    instructions: string;
    modelProvider: string;
    modelId: string;
    thinkingLevel?: string;
    executionId: string;
    effectKey: string;
    /** Shared batch identifier for sibling helpers spawned in the same parent turn. */
    batchId?: string;
  },
) {
  const { deps, run, runId, bot, thread } = ctx;
  const batchId = input.batchId ?? runId;
  if (!backgroundHelpersAllowed(run)) {
    return {
      error: SUBAGENT_DELEGATION_UNAVAILABLE,
    };
  }
  if (Boolean(input.modelProvider) !== Boolean(input.modelId)) {
    return { error: "model_provider and model_id must both be set" };
  }
  const { thinkingLevel } = input;
  if (thinkingLevel && !ThinkingLevelSchema.safeParse(thinkingLevel).success) {
    return { error: `thinking_level must be one of: ${ThinkingLevelSchema.options.join(", ")}` };
  }
  // An inherited parent pin is already stored and is not checked again.
  let modelProvider = input.modelProvider || (run.modelPinned ? run.modelProvider : "");
  let modelId = input.modelId || (run.modelPinned ? run.modelId : "");
  if (input.modelProvider && input.modelId) {
    const resolved = await resolveHelperModelPin(ctx, input.modelProvider, input.modelId);
    if ("error" in resolved) return resolved;
    modelProvider = resolved.provider;
    modelId = resolved.model;
  }
  const clientNonce = `background-helper:${input.effectKey}`;
  const started = (id: string | null) => ({
    ok: true as const,
    ...(id ? { id } : {}),
    name: input.name,
    note: startedNote(input.name),
  });
  const card: HelperBlock = {
    kind: "subagent",
    agentId: input.executionId,
    name: input.name,
    task: input.task,
    status: "running",
  };
  const committed = await deps.prisma.$transaction(async (tx) => {
    // Every start goes through this chat, so its lock makes the replay check and the cap exact
    // even when one turn starts several helpers at once.
    if (thread.groupId)
      await tx.$queryRaw`SELECT id FROM chat_groups WHERE id = ${thread.groupId} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM threads WHERE id = ${thread.id} FOR UPDATE`;
    // The cap belongs to the bot, including starts in different conversations. A helper waiting
    // on a question does no work and may wait for days, so it takes no place.
    await tx.$queryRaw`SELECT id FROM bots WHERE id = ${bot.id} FOR UPDATE`;
    const earlier = await tx.run.findFirst({
      where: { spaceId: run.spaceId, clientNonce },
      select: { sourceMessageId: true },
    });
    if (earlier) return { cardId: earlier.sourceMessageId, helperRunId: undefined };
    const running = await tx.run.count({
      where: {
        botId: bot.id,
        trigger: BACKGROUND_HELPER_TRIGGER,
        status: { in: [...QUEUE_HOLDING_RUN_STATUSES] },
      },
    });
    if (running >= maxParallelSubagents()) return "full" as const;
    // Only this turn's live worker may start one, but the card is not part of the turn: a turn
    // ending settles its own helper cards as stopped, while this helper keeps working.
    await assertRunCanWriteHistory(tx, runId, { lease: runLeaseFor(deps, runId) });
    const message = await createThreadMessageInTransaction(tx, {
      threadId: thread.id,
      role: "bot",
      blocks: [card],
      botId: bot.id,
      markUnread: false,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: run.spaceId,
      threadId: thread.id,
      botId: bot.id,
      type: "thread.message.created",
      payload: { messageId: message.id, role: "bot", blocks: [card] },
    });
    // The helper's own thread: no chat list shows it, nothing sent to the bot waits behind the
    // helper, and it goes when the bot is deleted. A helper started from a private chat keeps that
    // member on its thread so exports, departures and row security keep its content private too.
    const helperThread = await tx.thread.create({
      data: {
        spaceId: run.spaceId,
        userId: run.userId,
        helperBotId: bot.id,
        ...(ctx.privateMemberUserId ? { memberUserId: ctx.privateMemberUserId } : {}),
      },
      select: { id: true },
    });
    const task = await tx.task.create({
      data: {
        spaceId: run.spaceId,
        botId: bot.id,
        threadId: helperThread.id,
        userId: run.userId,
        prompt: helperPrompt(input),
        status: "queued",
      },
    });
    const helperRun = await tx.run.create({
      data: {
        spaceId: run.spaceId,
        botId: bot.id,
        threadId: helperThread.id,
        taskId: task.id,
        userId: run.userId,
        status: "queued",
        trigger: BACKGROUND_HELPER_TRIGGER,
        sourceMessageId: message.id,
        delegatedFromRunId: batchId,
        clientNonce,
        ...(modelProvider && modelId ? { modelProvider, modelId, modelPinned: true } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
      },
      select: { id: true },
    });
    // The originating user's files remain available even when the parent never booted
    // its computer. Keep the input on the helper's own history for restart and approval resume.
    const sources = await loadRunSourceAttachmentMessages(tx, {
      threadId: thread.id,
      runId,
      sourceMessageId: run.sourceMessageId,
    });
    // One message per source message, as they came, so the helper reads the newest one's pictures.
    for (const source of sources) {
      const attachments = storedMessageBlocks(source).filter(
        (block) => block.kind === "file" || block.kind === "image",
      );
      if (!attachments.length) continue;
      const input = await createThreadMessageInTransaction(tx, {
        threadId: helperThread.id,
        role: "user",
        authorUserId: run.userId,
        botId: bot.id,
        runId: helperRun.id,
        blocks: attachments,
        markUnread: false,
      });
      await appendEventInTransaction(tx, {
        spaceId: run.spaceId,
        threadId: helperThread.id,
        botId: bot.id,
        runId: helperRun.id,
        type: "thread.message.created",
        payload: { messageId: input.id, role: "user", blocks: attachments },
      });
    }
    return { cardId: message.id, eventSeq: event.seq, helperRunId: helperRun.id };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (committed === "full") {
    return {
      error: backgroundHelperLimitNote(maxParallelSubagents()),
    };
  }
  if (committed.helperRunId) {
    await deps.events.notify(thread.id, committed.eventSeq);
    await wakeRun(deps.jobs, committed.helperRunId);
  }
  return started(committed.cardId);
}

/**
 * Settle a finished helper's card and bring its result back to the chat that started it as a
 * new turn. Each helper returns once; a helper the user stopped only settles its card.
 */
export async function returnHelperOutcome(
  deps: HelperDeps,
  run: {
    id: string;
    spaceId: string;
    botId: string;
    userId: string;
    sourceMessageId?: string | null;
    delegatedFromRunId?: string | null;
  },
  outcome: { status: "completed" | "failed" | "stopped"; text: string },
) {
  // The card's chat, read first so the lock below can come before any other row.
  const source = run.sourceMessageId
    ? await deps.prisma.message.findUnique({
        where: { id: run.sourceMessageId },
        select: { threadId: true },
      })
    : null;
  const deadlineMs = helperFanInDeadlineMs();
  const committed = await deps.prisma.$transaction(async (tx) => {
    // Same lock order as clearing chat (and the cloud-agent wake): thread first.
    if (source) await tx.$queryRaw`SELECT id FROM threads WHERE id = ${source.threadId} FOR UPDATE`;
    const now = new Date();
    const claimed = await tx.run.updateMany({
      where: {
        id: run.id,
        trigger: BACKGROUND_HELPER_TRIGGER,
        status: { in: ["completed", "failed", "cancelled"] },
        botOutcomeReturnedAt: null,
      },
      data: { botOutcomeReturnedAt: now },
    });
    if (claimed.count !== 1 || !source || !run.sourceMessageId) return null;
    const card = await tx.message.findFirst({
      where: { id: run.sourceMessageId, threadId: source.threadId },
      select: {
        id: true,
        threadId: true,
        blocks: true,
        thread: {
          select: {
            groupId: true,
            memberUserId: true,
            group: {
              select: {
                archivedAt: true,
                members: { where: { botId: run.botId }, select: { botId: true } },
              },
            },
          },
        },
      },
    });
    const blocks = card ? storedMessageBlocks(card) : [];
    const helper = blocks.find((block): block is HelperBlock => block.kind === "subagent");
    // The chat was cleared since: nothing is left to settle or answer.
    if (!card || !helper) return null;
    if (outcome.status !== "completed") {
      const requests = await tx.message.findMany({
        where: { threadId: card.threadId, runId: run.id, role: "bot" },
        select: { id: true, blocks: true },
      });
      for (const request of requests) {
        const denied = changeMessageBlocks(request, (block) =>
          block.kind === "ask" && isApprovalAskBlock(block) && block.status !== "answered"
            ? { ...block, status: "answered" as const, answer: "deny" }
            : block,
        );
        if (!denied) continue;
        await tx.message.update({
          where: { id: request.id },
          data: { blocks: denied.stored },
        });
        await appendEventInTransaction(tx, {
          spaceId: run.spaceId,
          threadId: card.threadId,
          botId: run.botId,
          type: "thread.message.updated",
          runId: run.id,
          allowCancelledRun: true,
          payload: { messageId: request.id, role: "bot", blocks: denied.blocks },
        });
      }
    }
    const result =
      outcome.status === "stopped"
        ? STOPPED_HELPER_RESULT
        : helperResultText(outcome.text.trim() || "done.", undefined, RESULT_LIMIT);
    const settle = async (
      detail?: Pick<HelperBlock, "activity" | "filesMessageId">,
      wakeRunId?: string,
    ) => {
      const settled: HelperBlock = {
        ...helper,
        status: outcome.status === "completed" ? "completed" : "failed",
        ...detail,
        progress: undefined,
        result,
      };
      const next = changeMessageBlocks(card, (block) => (block === helper ? settled : block));
      if (!next) return null;
      const nextBlocks = next.blocks;
      await tx.message.update({ where: { id: card.id }, data: { blocks: next.stored } });
      const event = await appendEventInTransaction(tx, {
        spaceId: run.spaceId,
        threadId: card.threadId,
        botId: run.botId,
        type: "thread.message.updated",
        payload: { messageId: card.id, role: "bot", blocks: nextBlocks },
      });
      return { threadId: card.threadId, eventSeq: event.seq, wakeRunId };
    };
    if (
      outcome.status === "stopped" ||
      (card.thread?.group && (card.thread.group.archivedAt || !card.thread.group.members.length))
    )
      return settle();
    // Like the cloud-agent wake: only for a person still in the space and a bot still active
    // there. In a shared space that bot may be another member's; the turn runs as this person.
    const [member, bot] = await Promise.all([
      tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: run.spaceId, userId: run.userId } },
        select: { id: true },
      }),
      tx.bot.findFirst({
        where: { id: run.botId, spaceId: run.spaceId, archivedAt: null },
        select: { id: true },
      }),
    ]);
    if (!member || !bot) return settle();

    // Coalesced fan-in: if sibling helpers from the same parent turn (batchId = delegatedFromRunId)
    // are still active and within the short fan-in deadline, defer waking the parent turn until
    // the batch completes so one parent LLM turn receives all sibling results together.
    const batchId = run.delegatedFromRunId ?? undefined;
    let promptText = resultPrompt(helper.name, outcome.status, result);
    let attachmentRunIds: string[] = [run.id];
    let wakeNonce = `helper-result:${run.id}`;
    const includedSiblings: CoalescedHelperCard[] = [];

    if (batchId && typeof tx.run.findMany === "function") {
      const siblings = await tx.run.findMany({
        where: {
          spaceId: run.spaceId,
          botId: run.botId,
          trigger: BACKGROUND_HELPER_TRIGGER,
          delegatedFromRunId: batchId,
          id: { not: run.id },
        },
        select: {
          id: true,
          status: true,
          sourceMessageId: true,
          botOutcomeReturnedAt: true,
        },
      });
      const activeSiblings = siblings.filter((s) =>
        (ACTIVE_RUN_STATUSES as readonly string[]).includes(s.status),
      );
      const finishedSiblingIds = siblings
        .filter(
          (s) => s.status !== "cancelled" && s.botOutcomeReturnedAt !== null && s.sourceMessageId,
        )
        .map((s) => ({
          runId: s.id,
          messageId: s.sourceMessageId!,
          returnedAt: s.botOutcomeReturnedAt!,
        }));
      const batchNoncePrefix = `helper-result-batch:${batchId}:`;
      const alreadyWoken = await tx.run.findMany({
        where: {
          spaceId: run.spaceId,
          botId: run.botId,
          trigger: HELPER_RESULT_TRIGGER,
          OR: [
            ...(finishedSiblingIds.length > 0
              ? [{ clientNonce: { in: finishedSiblingIds.map((s) => `helper-result:${s.runId}`) } }]
              : []),
            { clientNonce: { startsWith: batchNoncePrefix } },
          ],
        },
        select: { delegatedFromRunId: true, clientNonce: true, createdAt: true },
      });
      const batchWakes = alreadyWoken.filter((w) => w.clientNonce?.startsWith(batchNoncePrefix));
      const hasBatchWake = batchWakes.length > 0;
      if (activeSiblings.length > 0 && deadlineMs > 0 && !hasBatchWake) {
        const earliestSettledMs = finishedSiblingIds.reduce(
          (min, s) => Math.min(min, s.returnedAt.getTime()),
          now.getTime(),
        );
        if (now.getTime() - earliestSettledMs < deadlineMs) {
          const ownReplies = await tx.message.findMany({
            where: { runId: run.id, role: "bot", threadId: { not: card.threadId } },
            orderBy: { seq: "asc" },
            select: { id: true, blocks: true },
          });
          const ownActivity = extractHelperActivity(
            ownReplies.flatMap((reply) => storedMessageBlocks(reply)),
          );
          const settled = await settle(ownActivity.length ? { activity: ownActivity } : undefined);
          return settled
            ? {
                ...settled,
                deferredBatch: {
                  batchId,
                  remainingMs: Math.max(250, deadlineMs - (now.getTime() - earliestSettledMs)),
                },
              }
            : null;
        }
      }
      if (finishedSiblingIds.length > 0) {
        const wokenRunIds = new Set(alreadyWoken.map((w) => w.delegatedFromRunId).filter(Boolean));
        let latestBatchWakeMs = -1;
        let batchWakeCoversAll = false;
        for (const w of batchWakes) {
          if (w.createdAt instanceof Date) {
            latestBatchWakeMs = Math.max(latestBatchWakeMs, w.createdAt.getTime());
          } else {
            batchWakeCoversAll = true;
          }
        }
        const coalescedSiblings = finishedSiblingIds.filter(
          (s) =>
            !wokenRunIds.has(s.runId) &&
            !batchWakeCoversAll &&
            (latestBatchWakeMs < 0 || s.returnedAt.getTime() > latestBatchWakeMs),
        );
        if (coalescedSiblings.length > 0) {
          const siblingCards = await tx.message.findMany({
            where: {
              threadId: card.threadId,
              id: { in: coalescedSiblings.map((s) => s.messageId) },
            },
            orderBy: { seq: "asc" },
            select: { id: true, blocks: true },
          });
          const runIdByMessageId = new Map(coalescedSiblings.map((s) => [s.messageId, s.runId]));
          const entries: Array<{ name: string; status: "completed" | "failed"; result: string }> =
            [];
          const includedRunIds: string[] = [];
          for (const siblingCard of siblingCards) {
            const sub = storedMessageBlocks(siblingCard).find(
              (block): block is HelperBlock => block.kind === "subagent",
            );
            if (
              !sub ||
              (sub.status !== "completed" && sub.status !== "failed") ||
              sub.result === STOPPED_HELPER_RESULT
            )
              continue;
            entries.push({
              name: sub.name,
              status: sub.status,
              result: sub.result ?? "done.",
            });
            const siblingRunId = runIdByMessageId.get(siblingCard.id);
            if (siblingRunId) {
              includedRunIds.push(siblingRunId);
              includedSiblings.push({
                runId: siblingRunId,
                card: siblingCard,
                helper: sub,
                status: sub.status,
              });
            }
          }
          if (entries.length > 0) {
            entries.push({ name: helper.name, status: outcome.status, result });
            promptText = coalescedResultPrompt(entries, activeSiblings.length);
            attachmentRunIds = [...includedRunIds, run.id];
            wakeNonce = `helper-result-batch:${batchId}:${run.id}`;
          }
        }
      }
    }
    const task = await tx.task.create({
      data: {
        spaceId: run.spaceId,
        botId: run.botId,
        threadId: card.threadId,
        userId: run.userId,
        prompt: promptText,
        status: "queued",
      },
    });
    const wake = await tx.run.create({
      data: {
        spaceId: run.spaceId,
        botId: run.botId,
        threadId: card.threadId,
        taskId: task.id,
        userId: run.userId,
        status: "queued",
        trigger: HELPER_RESULT_TRIGGER,
        delegatedFromRunId: run.id,
        clientNonce: wakeNonce,
      },
      select: { id: true },
    });
    // The last model turn may already have started when the user replied.
    // Let this helper's result turn take any reply any coalesced helper missed.
    await handOffMissedReplies(tx, card.threadId, wake.id, [
      ...includedSiblings.map((sibling) => ({
        runId: sibling.runId,
        cardId: sibling.card.id,
        status: sibling.status,
      })),
      { runId: run.id, cardId: card.id, status: outcome.status },
    ]);
    // Only the helper's own thread: whatever it already posted to this chat (an ask) is there.
    const replies = await tx.message.findMany({
      where: {
        runId: attachmentRunIds.length === 1 ? run.id : { in: attachmentRunIds },
        role: "bot",
        threadId: { not: card.threadId },
      },
      orderBy: { seq: "asc" },
      select: { id: true, runId: true, blocks: true },
    });
    const blocksByRun = blocksByHelperRun(replies, attachmentRunIds);
    const output = replies.flatMap((reply) => storedMessageBlocks(reply));
    const attachments = await shownInParentChat(
      tx,
      run,
      {
        groupId: card.thread?.groupId ?? null,
        memberUserId: card.thread?.memberUserId ?? null,
      },
      output,
    );
    let attachedMessageId: string | undefined;
    if (attachments.length) {
      const attached = await createThreadMessageInTransaction(tx, {
        threadId: card.threadId,
        botId: run.botId,
        role: "bot",
        runId: wake.id,
        blocks: attachments,
      });
      attachedMessageId = attached.id;
      await appendEventInTransaction(tx, {
        spaceId: run.spaceId,
        threadId: card.threadId,
        botId: run.botId,
        runId: wake.id,
        type: "thread.message.created",
        payload: { messageId: attached.id, role: "bot", blocks: attachments },
      });
    }
    for (const sibling of includedSiblings) {
      const siblingBlocks = blocksByRun.get(sibling.runId) ?? [];
      const siblingActivity = extractHelperActivity(siblingBlocks);
      const siblingFilesMessageId =
        attachedMessageId && hasFileOrImage(siblingBlocks) ? attachedMessageId : undefined;
      await updateHelperCardDetail(tx, {
        spaceId: run.spaceId,
        botId: run.botId,
        threadId: card.threadId,
        card: sibling.card,
        helper: sibling.helper,
        detail: {
          ...(!sibling.helper.activity?.length && siblingActivity.length
            ? { activity: siblingActivity }
            : {}),
          ...(siblingFilesMessageId ? { filesMessageId: siblingFilesMessageId } : {}),
        },
      });
    }
    const ownBlocks = blocksByRun.get(run.id) ?? [];
    // Only public action labels and counts, never notes, tool arguments or private text.
    const activity = extractHelperActivity(ownBlocks);
    const filesMessageId =
      attachedMessageId && hasFileOrImage(ownBlocks) ? attachedMessageId : undefined;
    const settled = await settle(
      { ...(activity.length ? { activity } : {}), ...(filesMessageId ? { filesMessageId } : {}) },
      wake.id,
    );
    return settled ? { ...settled, clearedBatchId: batchId } : null;
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (!committed) return;
  if ("clearedBatchId" in committed && committed.clearedBatchId) {
    const existingTimer = pendingBatchTimers.get(committed.clearedBatchId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      pendingBatchTimers.delete(committed.clearedBatchId);
    }
  }
  if ("deferredBatch" in committed && committed.deferredBatch) {
    const { batchId, remainingMs } = committed.deferredBatch;
    if (!pendingBatchTimers.has(batchId)) {
      const timer = setTimeout(() => {
        pendingBatchTimers.delete(batchId);
        void bestEffort(
          "flush deferred helper batch",
          flushDeferredHelperBatch(deps, {
            spaceId: run.spaceId,
            botId: run.botId,
            userId: run.userId,
            threadId: committed.threadId,
            batchId,
          }),
        );
      }, remainingMs);
      timer.unref?.();
      pendingBatchTimers.set(batchId, timer);
    }
  }
  await deps.events.notify(committed.threadId, committed.eventSeq);
  if ("wakeRunId" in committed && committed.wakeRunId && deps.jobs) {
    await wakeRun(deps.jobs, committed.wakeRunId);
  }
}

/** Wakes the parent turn with any already-settled sibling results if a slower sibling exceeds the fan-in deadline. */
async function flushDeferredHelperBatch(
  deps: HelperDeps,
  target: { spaceId: string; botId: string; userId: string; threadId: string; batchId: string },
): Promise<void> {
  const committed = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
    const alreadyWoken = await tx.run.findFirst({
      where: {
        spaceId: target.spaceId,
        botId: target.botId,
        trigger: HELPER_RESULT_TRIGGER,
        clientNonce: { startsWith: `helper-result-batch:${target.batchId}:` },
      },
      select: { id: true },
    });
    if (alreadyWoken) return null;
    const [thread, member, bot] = await Promise.all([
      tx.thread.findUnique({
        where: { id: target.threadId },
        select: {
          groupId: true,
          memberUserId: true,
          group: {
            select: {
              archivedAt: true,
              members: { where: { botId: target.botId }, select: { botId: true } },
            },
          },
        },
      }),
      tx.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: target.spaceId, userId: target.userId } },
        select: { id: true },
      }),
      tx.bot.findFirst({
        where: { id: target.botId, spaceId: target.spaceId, archivedAt: null },
        select: { id: true },
      }),
    ]);
    if (
      !thread ||
      !member ||
      !bot ||
      (thread.group && (thread.group.archivedAt || !thread.group.members.length))
    ) {
      return null;
    }
    const siblings = await tx.run.findMany({
      where: {
        spaceId: target.spaceId,
        botId: target.botId,
        trigger: BACKGROUND_HELPER_TRIGGER,
        delegatedFromRunId: target.batchId,
      },
      select: { id: true, status: true, sourceMessageId: true, botOutcomeReturnedAt: true },
    });
    const settled = siblings.filter(
      (s) => s.status !== "cancelled" && s.botOutcomeReturnedAt !== null && s.sourceMessageId,
    );
    if (settled.length === 0) return null;
    const activeCount = siblings.filter((s) =>
      (ACTIVE_RUN_STATUSES as readonly string[]).includes(s.status),
    ).length;
    const cards = await tx.message.findMany({
      where: { threadId: target.threadId, id: { in: settled.map((s) => s.sourceMessageId!) } },
      orderBy: { seq: "asc" },
      select: { id: true, blocks: true },
    });
    const runIdByMessageId = new Map(settled.map((s) => [s.sourceMessageId!, s.id]));
    const entries: Array<{ name: string; status: "completed" | "failed"; result: string }> = [];
    const includedRunIds: string[] = [];
    const includedHelpers: CoalescedHelperCard[] = [];
    for (const card of cards) {
      const sub = storedMessageBlocks(card).find(
        (block): block is HelperBlock => block.kind === "subagent",
      );
      if (
        !sub ||
        (sub.status !== "completed" && sub.status !== "failed") ||
        sub.result === STOPPED_HELPER_RESULT
      )
        continue;
      entries.push({ name: sub.name, status: sub.status, result: sub.result ?? "done." });
      const siblingRunId = runIdByMessageId.get(card.id);
      if (siblingRunId) {
        includedRunIds.push(siblingRunId);
        includedHelpers.push({
          runId: siblingRunId,
          card,
          helper: sub,
          status: sub.status,
        });
      }
    }
    if (entries.length === 0) return null;
    const task = await tx.task.create({
      data: {
        spaceId: target.spaceId,
        botId: target.botId,
        threadId: target.threadId,
        userId: target.userId,
        prompt: coalescedResultPrompt(entries, activeCount),
        status: "queued",
      },
    });
    const wake = await tx.run.create({
      data: {
        spaceId: target.spaceId,
        botId: target.botId,
        threadId: target.threadId,
        taskId: task.id,
        userId: target.userId,
        status: "queued",
        trigger: HELPER_RESULT_TRIGGER,
        delegatedFromRunId:
          includedRunIds[includedRunIds.length - 1] ?? settled[settled.length - 1]!.id,
        clientNonce: `helper-result-batch:${target.batchId}:deadline`,
      },
      select: { id: true },
    });
    await handOffMissedReplies(
      tx,
      target.threadId,
      wake.id,
      includedHelpers.map((helper) => ({
        runId: helper.runId,
        cardId: helper.card.id,
        status: helper.status,
      })),
    );
    const replies = await tx.message.findMany({
      where: {
        runId: includedRunIds.length === 1 ? includedRunIds[0]! : { in: includedRunIds },
        role: "bot",
        threadId: { not: target.threadId },
      },
      orderBy: { seq: "asc" },
      select: { id: true, runId: true, blocks: true },
    });
    const blocksByRun = blocksByHelperRun(replies, includedRunIds);
    const attachments = await shownInParentChat(
      tx,
      { spaceId: target.spaceId, botId: target.botId, userId: target.userId },
      {
        groupId: thread.groupId ?? null,
        memberUserId: thread.memberUserId ?? null,
      },
      replies.flatMap((reply) => storedMessageBlocks(reply)),
    );
    let eventSeq: number | undefined;
    let attachedMessageId: string | undefined;
    if (attachments.length) {
      const attached = await createThreadMessageInTransaction(tx, {
        threadId: target.threadId,
        botId: target.botId,
        role: "bot",
        runId: wake.id,
        blocks: attachments,
      });
      attachedMessageId = attached.id;
      eventSeq = (
        await appendEventInTransaction(tx, {
          spaceId: target.spaceId,
          threadId: target.threadId,
          botId: target.botId,
          runId: wake.id,
          type: "thread.message.created",
          payload: { messageId: attached.id, role: "bot", blocks: attachments },
        })
      ).seq;
    }
    for (const helper of includedHelpers) {
      const helperBlocks = blocksByRun.get(helper.runId) ?? [];
      const helperActivity = extractHelperActivity(helperBlocks);
      const helperFilesMessageId =
        attachedMessageId && hasFileOrImage(helperBlocks) ? attachedMessageId : undefined;
      const updatedSeq = await updateHelperCardDetail(tx, {
        spaceId: target.spaceId,
        botId: target.botId,
        threadId: target.threadId,
        card: helper.card,
        helper: helper.helper,
        detail: {
          ...(!helper.helper.activity?.length && helperActivity.length
            ? { activity: helperActivity }
            : {}),
          ...(helperFilesMessageId ? { filesMessageId: helperFilesMessageId } : {}),
        },
      });
      if (updatedSeq !== undefined) eventSeq = updatedSeq;
    }
    return { wakeRunId: wake.id, eventSeq };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (!committed) return;
  if (committed.eventSeq !== undefined) {
    await deps.events.notify(target.threadId, committed.eventSeq);
  }
  if (committed.wakeRunId && deps.jobs) await wakeRun(deps.jobs, committed.wakeRunId);
}

type ShownBlock = Extract<
  MessageBlock,
  { kind: "file" | "image" | "app" | "products" | "chart" | "page" }
>;
const SHOWN_KINDS = new Set<MessageBlock["kind"]>([
  "file",
  "image",
  "app",
  "products",
  "chart",
  "page",
]);

/**
 * What a helper showed that its parent chat shows too: files, images, widgets, product cards,
 * charts and the latest card of each page, never its private text or steps. A widget or page is
 * forwarded only when this bot made it for this chat's group (or no group), in this Space, and a
 * page from a member's private chat only into that chat.
 */
async function shownInParentChat(
  tx: Prisma.TransactionClient,
  run: { spaceId: string; botId: string; userId: string },
  chat: { groupId: string | null; memberUserId: string | null },
  blocks: MessageBlock[],
): Promise<ShownBlock[]> {
  const { groupId, memberUserId } = chat;
  const kept = blocks.filter((block): block is ShownBlock => SHOWN_KINDS.has(block.kind));
  // Each page keeps only its newest version's card, where that card came.
  const latest = new Map<string, ShownBlock & { kind: "page" }>();
  for (const block of kept) {
    if (block.kind !== "page") continue;
    const shown = latest.get(block.pageId);
    if (!shown || block.version >= shown.version) latest.set(block.pageId, block);
  }
  const candidates = kept.filter(
    (block) => block.kind !== "page" || latest.get(block.pageId) === block,
  );
  const appIds = candidates.flatMap((block) => (block.kind === "app" ? [block.artifactId] : []));
  const pageIds = candidates.flatMap((block) => (block.kind === "page" ? [block.pageId] : []));
  // Not by run: identical widget HTML is stored once and reused by later runs.
  const apps = appIds.length
    ? await tx.artifact.findMany({
        where: {
          id: { in: appIds },
          spaceId: run.spaceId,
          botId: run.botId,
          groupId,
          memberUserId,
          mimeType: MCP_APP_MIME_TYPE,
        },
        select: { id: true },
      })
    : [];
  const ownPages = pageIds.length
    ? await tx.page.findMany({
        where: {
          id: { in: pageIds },
          ...chatResourceScope({ ...run, groupId, memberUserId }),
        },
        select: { id: true },
      })
    : [];
  const appOk = new Set(apps.map(({ id }) => id));
  const pageOk = new Set(ownPages.map(({ id }) => id));
  return candidates.filter(
    (block) =>
      (block.kind !== "app" || appOk.has(block.artifactId)) &&
      (block.kind !== "page" || pageOk.has(block.pageId)),
  );
}

interface CoalescedHelperCard {
  runId: string;
  card: { id: string; blocks: unknown };
  helper: HelperBlock;
  status: "completed" | "failed";
}

function extractHelperActivity(blocks: readonly MessageBlock[]) {
  return blocks.flatMap((block) =>
    block.kind === "steps" ? block.steps.map(({ label, count }) => ({ label, count })) : [],
  );
}

function hasFileOrImage(blocks: readonly MessageBlock[]): boolean {
  return blocks.some((block) => block.kind === "file" || block.kind === "image");
}

function blocksByHelperRun(
  replies: ReadonlyArray<{ id: string; runId?: string | null; blocks: unknown }>,
  runIds: readonly string[],
): Map<string, MessageBlock[]> {
  const byRun = new Map<string, MessageBlock[]>();
  const singleRunId = runIds.length === 1 ? runIds[0] : undefined;
  for (const reply of replies) {
    const ownerRunId = reply.runId ?? singleRunId;
    if (!ownerRunId) continue;
    const list = byRun.get(ownerRunId) ?? [];
    list.push(...storedMessageBlocks(reply));
    byRun.set(ownerRunId, list);
  }
  return byRun;
}

async function handOffMissedReplies(
  tx: Prisma.TransactionClient,
  threadId: string,
  wakeRunId: string,
  helpers: ReadonlyArray<{ runId: string; cardId: string; status: "completed" | "failed" }>,
) {
  for (const target of helpers) {
    await tx.steeringMessage.updateMany({
      where: {
        runId: target.runId,
        message: { threadId, replyToMessageId: target.cardId },
        ...(target.status === "completed" ? { claimedAt: null } : {}),
      },
      data: { runId: wakeRunId, claimedAt: null },
    });
  }
}

async function updateHelperCardDetail(
  tx: Prisma.TransactionClient,
  input: {
    spaceId: string;
    botId: string;
    threadId: string;
    card: { id: string; blocks: unknown };
    helper: HelperBlock;
    detail: Pick<HelperBlock, "activity" | "filesMessageId">;
  },
): Promise<number | undefined> {
  if (!input.detail.activity?.length && !input.detail.filesMessageId) return undefined;
  const updatedBlock: HelperBlock = { ...input.helper, ...input.detail };
  const next = changeMessageBlocks(input.card, (block) =>
    block === input.helper ? updatedBlock : block,
  );
  if (!next) return undefined;
  await tx.message.update({ where: { id: input.card.id }, data: { blocks: next.stored } });
  const event = await appendEventInTransaction(tx, {
    spaceId: input.spaceId,
    threadId: input.threadId,
    botId: input.botId,
    type: "thread.message.updated",
    payload: { messageId: input.card.id, role: "bot", blocks: next.blocks },
  });
  return event.seq;
}
