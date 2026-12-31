import type { AgentToolCompletion } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";
import { encodeForChat } from "../../media/tool-result-image.js";
import { storeStepPicture } from "../../storage/thread-artifacts.js";
import type { RunContext } from "../assembly/run-context.js";
import { isSecretTool } from "./tool-completion-audit.js";

const PICTURES_PER_CALL = 4;
/** A long computer task takes a screenshot after most actions; the chat keeps no more than these. */
const PICTURES_PER_REPLY = 40;

type PictureContext = Pick<RunContext, "deps" | "run" | "bot" | "thread" | "runId" | "state">;

function returnedPictures(completion: AgentToolCompletion): Uint8Array[] {
  if (completion.paused || completion.error !== undefined || isSecretTool(completion.name))
    return [];
  const content = (completion.result as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return [];
  return content
    .flatMap((part: { type?: unknown; data?: unknown } | null) =>
      part?.type === "image" && typeof part.data === "string"
        ? [new Uint8Array(Buffer.from(part.data, "base64"))]
        : [],
    )
    .slice(0, PICTURES_PER_CALL);
}

/**
 * Saves copies of the pictures a call returned, so its owner sees what the bot looked at.
 * Undefined when there is nothing to save. Never rejects: a picture that cannot be kept is left out.
 */
export function keepStepPictures(
  ctx: PictureContext,
  completion: AgentToolCompletion,
): Promise<string[]> | undefined {
  const { reply } = ctx.state;
  const { artifacts, prisma } = ctx.deps;
  if (!artifacts) return undefined;
  const kept = [...(reply.toolPictures?.values() ?? [])].flat().length;
  const pictures = returnedPictures(completion).slice(0, Math.max(0, PICTURES_PER_REPLY - kept));
  if (pictures.length === 0) return undefined;
  const save = async (bytes: Uint8Array, index: number) => {
    try {
      const image = await encodeForChat(bytes);
      if (!image) return [];
      return [
        await storeStepPicture(
          { prisma, artifacts },
          {
            spaceId: ctx.run.spaceId,
            userId: ctx.run.userId,
            botId: ctx.bot.id,
            groupId: ctx.thread.groupId ?? undefined,
            runId: ctx.runId,
            operationId: `${ctx.runId}:${completion.executionId}:picture-${index}`,
            image,
          },
        ),
      ];
    } catch (error) {
      getLogger().warn("step picture save failed", { error });
      return [];
    }
  };
  reply.pendingPictures ??= new Set();
  const { pendingPictures } = reply;
  const saving = Promise.all(pictures.map(save)).then((saved) => {
    const ids = [...new Set(saved.flat())];
    if (ids.length > 0) {
      reply.toolPictures ??= new Map();
      reply.toolPictures.set(completion.executionId, ids);
    }
    pendingPictures.delete(saving);
    return ids;
  });
  pendingPictures.add(saving);
  return saving;
}

/** Waits for pictures still being saved, so the finished reply points at all of them. */
export async function settleStepPictures(ctx: Pick<RunContext, "state">): Promise<void> {
  await Promise.all(ctx.state.reply.pendingPictures ?? []);
}
