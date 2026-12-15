import type { Actor } from "@rakazo/contracts";
import { ToolUsageHistorySchema } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { readJsonColumn } from "@rakazo/db";
import { parseJson } from "../http/http-body.js";

/** Conversation authorization is checked before calling this reader. Only the run owner gets details. */
export async function readToolUsage(
  prisma: PrismaClient,
  actor: Pick<Actor, "spaceId" | "userId">,
  threadId: string,
  messageId: string,
) {
  const message = await prisma.message.findFirst({
    where: { id: messageId, threadId, role: "bot", thread: { spaceId: actor.spaceId } },
    select: { runId: true, botId: true },
  });
  if (!message?.runId || !message.botId) return null;
  const run = await prisma.run.findFirst({
    where: {
      id: message.runId,
      botId: message.botId,
      threadId,
      spaceId: actor.spaceId,
      userId: actor.userId,
    },
    select: { id: true },
  });
  if (!run) return null;
  const stored = await prisma.message.findFirst({
    where: { id: messageId, threadId, role: "bot", runId: run.id },
    select: { id: true, threadId: true, toolUsage: true },
  });
  if (!stored?.toolUsage) return null;
  return readJsonColumn(
    ToolUsageHistorySchema,
    parseJson(stored.toolUsage),
    { table: "messages", id: messageId, column: "toolUsage" },
    "reject",
  );
}
