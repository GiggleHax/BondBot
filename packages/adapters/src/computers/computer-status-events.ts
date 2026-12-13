import type { PrismaClient, ThreadEvents } from "@rakazo/db";

interface ComputerRestartEventDetail {
  lastRestartAt: string;
  lastRestartReason: string;
}

export async function announceComputerStatus(
  deps: { prisma: PrismaClient; events: ThreadEvents },
  computer: {
    id: string;
    spaceId: string;
    scope?: string;
    userId?: string;
    memberBotId?: string | null;
  },
  status: "running" | "suspended" | "stopped",
  restart?: ComputerRestartEventDetail,
): Promise<void> {
  const payload = restart ? { status, ...restart } : { status };
  if (computer.scope === "member" && computer.memberBotId && computer.userId) {
    const thread = await deps.prisma.thread.findUnique({
      where: {
        memberBotId_memberUserId: {
          memberBotId: computer.memberBotId,
          memberUserId: computer.userId,
        },
      },
      select: { id: true },
    });
    if (!thread) return;
    await deps.events.append({
      spaceId: computer.spaceId,
      threadId: thread.id,
      botId: computer.memberBotId,
      type: "computer.status",
      payload,
    });
    return;
  }
  const bots = await deps.prisma.bot.findMany({
    where: { computerId: computer.id },
    select: { id: true, thread: { select: { id: true } } },
  });
  for (const bot of bots) {
    if (!bot.thread) continue;
    await deps.events.append({
      spaceId: computer.spaceId,
      threadId: bot.thread.id,
      botId: bot.id,
      type: "computer.status",
      payload,
    });
  }
}
