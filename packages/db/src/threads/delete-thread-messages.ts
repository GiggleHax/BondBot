import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { ProductEvent } from "@rakazo/contracts";
import { STEP_SCREENSHOT_MIME_TYPES } from "@rakazo/contracts";
import { expireComputerExecutionLeases } from "../computers/computers.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { THREAD_LOCK_TRANSACTION_OPTIONS } from "../database/transaction-retry.js";
import { cancelRunsInTransaction, conversationRunsWhere } from "../runs/cancel-runs.js";
import { publishSpaceChange } from "../spaces/space-changes.js";
import { mapProductEvent, notifyRealtime } from "./event-stream.js";
import type { appendEventInTransaction } from "./events.js";
import type { appendCancelledRunEvents } from "./thread-steering.js";

export interface DeleteThreadMessagesInput {
  spaceId: string;
  threadId: string;
  botId: string;
  groupId?: string;
  memberUserId?: string;
  messageIds?: string[];
  fromMessageId?: string;
}

export interface DeleteThreadMessagesResult {
  event: ProductEvent | null;
  deletedMessageIds: string[];
  cancelledRunIds: string[];
  removedStorageKeys: string[];
  compactionScrubbed: boolean;
  historyCompactionGeneration: number;
}

/** The event writers, handed in because events.ts itself calls this. */
interface EventWriters {
  appendEvent: typeof appendEventInTransaction;
  appendCancelledRuns: typeof appendCancelledRunEvents;
}

export async function deleteThreadMessages(
  prisma: PrismaClient,
  input: DeleteThreadMessagesInput,
  { appendEvent, appendCancelledRuns }: EventWriters,
  realtime?: RealtimeFanout,
): Promise<DeleteThreadMessagesResult> {
  const committed = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (input.groupId) {
      await tx.$queryRaw`
        SELECT id FROM chat_groups
        WHERE id = ${input.groupId} AND "spaceId" = ${input.spaceId}
        FOR NO KEY UPDATE`;
    }
    const thread = await tx.thread.update({
      where: {
        id: input.threadId,
        spaceId: input.spaceId,
        ...(input.groupId
          ? { groupId: input.groupId }
          : input.memberUserId
            ? { memberBotId: input.botId, memberUserId: input.memberUserId }
            : { botId: input.botId }),
      },
      data: { nextMessageSeq: { increment: 0 } },
      select: {
        id: true,
        userId: true,
        historyCompactedUpToSeq: true,
        historyCompactionSummary: true,
        historyCompactionGeneration: true,
      },
    });

    const targetIds = new Set<string>(input.messageIds ?? []);
    if (input.fromMessageId) {
      const anchor = await tx.message.findFirst({
        where: { id: input.fromMessageId, threadId: input.threadId },
        select: { seq: true },
      });
      if (anchor) {
        const tail = await tx.message.findMany({
          where: { threadId: input.threadId, seq: { gte: anchor.seq } },
          select: { id: true },
        });
        for (const row of tail) targetIds.add(row.id);
      }
    }

    const ids = [...targetIds];
    if (ids.length === 0) {
      return {
        event: null,
        deletedMessageIds: [],
        cancelledRunIds: [],
        removedStorageKeys: [],
        compactionScrubbed: false,
        historyCompactionGeneration: thread.historyCompactionGeneration,
      };
    }

    const targets = await tx.message.findMany({
      where: { threadId: input.threadId, id: { in: ids } },
      select: { id: true, seq: true, runId: true },
    });
    if (targets.length === 0) {
      return {
        event: null,
        deletedMessageIds: [],
        cancelledRunIds: [],
        removedStorageKeys: [],
        compactionScrubbed: false,
        historyCompactionGeneration: thread.historyCompactionGeneration,
      };
    }

    const deletedMessageIds = targets.map((m) => m.id);
    const activeRuns = await tx.run.findMany({
      where: {
        spaceId: input.spaceId,
        ...conversationRunsWhere(input.threadId),
        status: { in: ["queued", "leased", "running", "waiting_input", "waiting_takeover"] },
      },
      select: { id: true, taskId: true, userId: true, spaceId: true, botId: true, threadId: true },
    });
    const now = new Date();
    const cancelledRuns =
      activeRuns.length > 0 ? await cancelRunsInTransaction(tx, activeRuns, now) : [];
    const cancelledRunIds = cancelledRuns.map((run) => run.id);
    if (cancelledRunIds.length > 0) {
      await expireComputerExecutionLeases(tx, { runId: { in: cancelledRunIds } });
    }

    const touchedRunIds = [...new Set(targets.flatMap((m) => (m.runId ? [m.runId] : [])))];
    await tx.message.deleteMany({
      where: { threadId: input.threadId, id: { in: deletedMessageIds } },
    });
    // Clean up step screenshots whose owning run no longer has any surviving message in the thread.
    let removedStorageKeys: string[] = [];
    if (touchedRunIds.length > 0) {
      const surviving = await tx.message.findMany({
        where: { threadId: input.threadId, runId: { in: touchedRunIds } },
        select: { runId: true },
        distinct: ["runId"],
      });
      const survivingSet = new Set(surviving.map((row) => row.runId));
      const orphanedRunIds = touchedRunIds.filter((id) => !survivingSet.has(id));
      if (orphanedRunIds.length > 0) {
        const screenshots = await tx.artifact.findMany({
          where: {
            spaceId: input.spaceId,
            mimeType: { in: STEP_SCREENSHOT_MIME_TYPES },
            runId: { in: orphanedRunIds },
          },
          select: { id: true, storageKey: true },
        });
        if (screenshots.length > 0) {
          await tx.artifact.deleteMany({
            where: { id: { in: screenshots.map((row) => row.id) } },
          });
          removedStorageKeys = screenshots.map((row) => row.storageKey);
        }
      }
    }
    const minDeletedSeq = Math.min(...targets.map((m) => m.seq));
    const compactionScrubbed =
      thread.historyCompactedUpToSeq !== null && minDeletedSeq <= thread.historyCompactedUpToSeq;

    await tx.thread.update({
      where: { id: input.threadId },
      data: {
        contextEpoch: { increment: 1 },
        ...(compactionScrubbed
          ? {
              historyCompactedUpToSeq: null,
              historyCompactionSummary: null,
              historyCompactionGeneration: { increment: 1 },
            }
          : {}),
      },
    });

    if (input.groupId) {
      await tx.chatGroup.update({ where: { id: input.groupId }, data: { updatedAt: now } });
    } else {
      await tx.bot.update({
        where: { id: input.botId, spaceId: input.spaceId },
        data: { updatedAt: now },
      });
    }

    const event = await appendEvent(tx, {
      spaceId: input.spaceId,
      threadId: input.threadId,
      botId: input.botId,
      type: "thread.messages_deleted",
      payload: { messageIds: deletedMessageIds },
    });
    const cancelledCursors = await appendCancelledRuns(tx, cancelledRuns, "messages_deleted");
    const notifyCursors = new Map([[input.threadId, event.seq], ...cancelledCursors]);
    return {
      event,
      deletedMessageIds,
      cancelledRunIds,
      removedStorageKeys,
      compactionScrubbed,
      historyCompactionGeneration: thread.historyCompactionGeneration,
      notifyCursors,
    };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
  if (committed.event) {
    for (const [threadId, seq] of committed.notifyCursors ?? [])
      await notifyRealtime(realtime, threadId, seq);
  }
  if (committed.cancelledRunIds.length > 0) {
    await publishSpaceChange(realtime, input.spaceId, "runs");
  }
  return {
    event: committed.event ? mapProductEvent(committed.event) : null,
    deletedMessageIds: committed.deletedMessageIds,
    cancelledRunIds: committed.cancelledRunIds,
    removedStorageKeys: committed.removedStorageKeys,
    compactionScrubbed: committed.compactionScrubbed,
    historyCompactionGeneration: committed.historyCompactionGeneration,
  };
}
