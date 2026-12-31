import type { MessageBlock, StepCallTimes, ToolStepName } from "@rakazo/contracts";

export type LiveMessageUpdate =
  | { type: "progress"; payload: Record<string, unknown> | undefined }
  | { type: "tool"; name: ToolStepName; milestone?: string; call?: StepCallTimes }
  | { type: "tool_finished"; executionId: string; finishedAt: string; pictures?: string[] };

/** A live call event can already carry its finish if completion was published first. */
export function liveToolCall(payload: Record<string, unknown> | undefined): StepCallTimes {
  return {
    ...(typeof payload?.executionId === "string" ? { id: payload.executionId } : {}),
    ...(typeof payload?.startedAt === "string" ? { startedAt: payload.startedAt } : {}),
    ...(typeof payload?.finishedAt === "string" ? { finishedAt: payload.finishedAt } : {}),
    ...(typeof payload?.title === "string" ? { title: payload.title } : {}),
    ...(typeof payload?.detail === "string" ? { detail: payload.detail } : {}),
    ...livePictures(payload),
  };
}

function livePictures(payload: Record<string, unknown> | undefined): { pictures?: string[] } {
  if (!Array.isArray(payload?.pictures)) return {};
  const pictures = payload.pictures.filter((id): id is string => typeof id === "string");
  return pictures.length > 0 ? { pictures } : {};
}

export function liveToolCalled(
  payload: Record<string, unknown>,
): Extract<LiveMessageUpdate, { type: "tool" }> {
  return {
    type: "tool",
    name:
      typeof payload.stepLabel === "string"
        ? { label: payload.stepLabel }
        : String(payload.name ?? ""),
    milestone: typeof payload.milestone === "string" ? payload.milestone : undefined,
    call: liveToolCall(payload),
  };
}

/** The live update for a finished call, or null when the event carries no finish time. */
export function liveToolFinished(
  payload: Record<string, unknown> | undefined,
): Extract<LiveMessageUpdate, { type: "tool_finished" }> | null {
  return typeof payload?.executionId === "string" && typeof payload.finishedAt === "string"
    ? {
        type: "tool_finished",
        executionId: payload.executionId,
        finishedAt: payload.finishedAt,
        ...livePictures(payload),
      }
    : null;
}

export function withCallFinished(
  blocks: readonly MessageBlock[],
  executionId: string,
  finishedAt: string,
  pictures?: string[],
): MessageBlock[] {
  const finish = (times: StepCallTimes[]) =>
    times.map((times) =>
      times.id === executionId ? { ...times, finishedAt, ...(pictures && { pictures }) } : times,
    );
  return blocks.map((block): MessageBlock => {
    if (block.kind === "steps")
      return {
        ...block,
        steps: block.steps.map((step) =>
          step.callTimes ? { ...step, callTimes: finish(step.callTimes) } : step,
        ),
      };
    if (block.kind === "progress" && block.pendingToolCalls)
      return { ...block, pendingToolCalls: finish(block.pendingToolCalls) };
    return block;
  });
}
