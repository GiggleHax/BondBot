import type { MemoryStore } from "@rakazo/adapter-kit";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import { MEMORY_INDEX_PATH } from "@rakazo/contracts";
import { buildSkillMd, ClientError, parseSkillMd, retry } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  lockPendingMemorySuggestion,
  reviewableMemorySuggestion,
  settleMemorySuggestion,
} from "@rakazo/db";
import { stampMemoryEntry, userMemoryDate } from "./memory-expiry.js";
import { editMemory } from "./memory-tools.js";

export class MemorySuggestionReviewedError extends ClientError {
  constructor() {
    super("CONFLICT", "This suggestion was already reviewed.");
  }
}

/**
 * Settles a suggestion its reviewer approved or rejected. The suggestion stays locked while an
 * approval writes the learning, or the reviewer's edit of it, into the bot's memory through the
 * memory store, so a second reviewer cannot settle it meanwhile, and a failed write leaves it
 * pending.
 */
export async function reviewMemorySuggestion(
  deps: { prisma: PrismaClient; memory: MemoryStore; now?: () => Date },
  actor: Pick<Actor, "spaceId" | "userId">,
  input: {
    suggestionId: string;
    decision: "approve" | "reject";
    content?: string;
    targetScope?: "bot" | "user";
  },
  signal: AbortSignal = new AbortController().signal,
): Promise<void> {
  const suggestion = await reviewableMemorySuggestion(deps.prisma, actor, input.suggestionId);
  if (suggestion.status !== "pending") throw new MemorySuggestionReviewedError();
  const content = (input.content ?? suggestion.content).trim();
  const resolvedScope: "bot" | "user" =
    input.targetScope ?? (suggestion.targetScope === "user" ? "user" : "bot");
  const today =
    input.decision === "approve"
      ? await userMemoryDate(deps.prisma, actor.userId, deps.now?.() ?? new Date())
      : "";
  await deps.prisma.$transaction(
    async (tx) => {
      if (!(await lockPendingMemorySuggestion(tx, suggestion.id)))
        throw new MemorySuggestionReviewedError();
      if (input.decision === "reject")
        return settleMemorySuggestion(tx, actor, { id: suggestion.id, status: "rejected" });
      if (suggestion.kind === "skill") {
        const parsed = parseSkillMd(content);
        const name = "error" in parsed ? suggestion.title?.trim() || "Bot Skill" : parsed.name;
        const description =
          "error" in parsed
            ? suggestion.description?.trim() || "Approved bot skill"
            : parsed.description;
        const skillMd =
          "error" in parsed
            ? buildSkillMd({ name, description, body: content })
            : buildSkillMd(parsed);
        await tx.agentSkill.create({
          data: {
            spaceId: actor.spaceId,
            userId: actor.userId,
            botId: resolvedScope === "user" ? null : suggestion.botId,
            name,
            description,
            content: skillMd,
            source: "user",
            allSpaces: false,
          },
        });
      } else {
        await addToBotMemory(deps.memory, actor, {
          botId: suggestion.botId,
          scope: resolvedScope,
          path: suggestion.title?.trim() || MEMORY_INDEX_PATH,
          content,
          today,
          signal,
        });
      }
      await settleMemorySuggestion(tx, actor, {
        id: suggestion.id,
        status: "approved",
        ...(content === suggestion.content ? {} : { content }),
      });
    },
    { timeout: 30_000 },
  );
}

async function addToBotMemory(
  memory: MemoryStore,
  actor: Pick<Actor, "spaceId" | "userId">,
  input: {
    botId: string;
    scope: "bot" | "user";
    path?: string;
    content: string;
    today: string;
    signal: AbortSignal;
  },
) {
  const owner =
    input.scope === "user"
      ? ({ scope: "user" as const } as const)
      : ({ scope: "bot" as const, botId: input.botId } as const);
  const targetPath = input.path?.trim() || MEMORY_INDEX_PATH;
  const context = {
    operationId: "memory-suggestion",
    traceId: input.botId,
    spaceId: actor.spaceId,
    userId: actor.userId,
    botId: input.botId,
    signal: input.signal,
    manualEdit: true,
  };
  // A concurrent save changes the revision, so re-read and add the entry again.
  await retry(
    async () => {
      const existing = (await memory.read({ ...owner, path: targetPath }, context)).documents[0];
      const edit = editMemory(existing?.content ?? "", [
        { action: "add", content: stampMemoryEntry(input.content, input.today) },
      ]);
      if ("error" in edit)
        throw new ClientError("CONFLICT", "This bot's memory is full. Make room, then approve.");
      if (edit.content === (existing?.content ?? "")) return;
      await memory.commit(
        {
          ...owner,
          path: targetPath,
          content: edit.content,
          expectedRevision: existing?.revision ?? 0,
        },
        context,
      );
    },
    {
      attempts: 3,
      delayMs: 0,
      retryable: (error) => error instanceof MemoryRevisionConflictError,
      signal: input.signal,
    },
  );
}
