import { humanizeToolName, isBackgroundRunTrigger, toolStepLabel } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import { isToolPauseResult } from "../../approvals/approval-effect.js";
import { prepareConversationRetention } from "../../memory/conversation-submission.js";
import { returnBotMessageOutcome } from "../../messaging/bot-messages.js";
import { connectorStepNames } from "../../runtime/pi/tools/tool-activity.js";
import { loopGuardNudgePrompt } from "../assembly/continuation.prompt.js";
import type { RunContext } from "../assembly/run-context.js";
import { publishMessage, redactBlocks } from "../assembly/run-messages.js";
import { finishFailedRun } from "../lifecycle/run-fail.js";
import { enqueueSteeringContinuation, renewRunLease } from "../lifecycle/run-lifecycle.js";
import {
  flushPendingTools,
  flushProgress,
  publishMidTurnNarration,
  showNarrationStatus,
  tryFlushPendingTools,
  withReplyToolOutcomes,
} from "../lifecycle/run-progress.js";
import { applyTool } from "../tools/run-tools.js";
import {
  USER_COMPUTER_SHELL_TOOL,
  userComputerShellStepLabel,
} from "../tools/run-tools-user-computer.js";
import type { RuntimeEvent } from "./run-turn.js";
import { keepStepPictures, settleStepPictures } from "./step-pictures.js";
import {
  appendToolCompletionAudit,
  logLoopGuardStop,
  toolCompletionFromResult,
  toolCompletionOutcome,
} from "./tool-completion-audit.js";
import {
  advanceOverLimitActionCalls,
  advanceToolCallLoopGuard,
  loopGuardNudge,
  loopGuardStop,
  loopGuardStopText,
  MAX_CONSECUTIVE_OVER_LIMIT_ACTION_CALLS,
  overLimitStopText,
  toolResultFingerprint,
} from "./tool-loop.js";
import type { ToolRefusal } from "./tool-refusal.js";
import { refusalCode } from "./tool-refusal.js";
import {
  keepToolStepResult,
  keptToolArguments,
  saveLatestStepScreenshot,
} from "./tool-step-calls.js";
import { toolStepDisplay } from "./tool-step-display.js";
import { displayToolCallArguments, keepDisplayToolResult } from "./tool-usage-display.js";

function showToolStep(ctx: RunContext, event: RuntimeEvent<"tool">, stepLabel?: string) {
  const { reply } = ctx.state;
  // Queued first so the text written before this call becomes its note.
  const stepNames = connectorStepNames(ctx.tools.connector.get(event.name), event.args);
  const callSteps = stepNames.length > 0 ? stepNames : [event.name];
  const stepNamesForDisplay = stepLabel ? [{ label: stepLabel }] : callSteps;
  reply.pendingToolNames.push(...stepNamesForDisplay);
  // A call that shows as its own step keeps what it was called with, for later turns to replay.
  const ownStep = callSteps.length === 1 && callSteps[0] === event.name;
  const early = reply.earlyCompletions?.get(event.executionId);
  reply.earlyCompletions?.delete(event.executionId);
  if (ownStep) {
    reply.toolStepCalls.set(
      event.executionId,
      event.viaCodeMode
        ? { viaCodeMode: true }
        : { arguments: keptToolArguments(event.args, ctx.secrets) },
    );
    if (early) keepToolStepResult(reply, early, ctx.secrets);
  }
  const usage = displayToolCallArguments(event.name, event.args, ctx.secrets);
  if (usage) {
    reply.toolUsage ??= new Map();
    reply.toolUsage.set(event.executionId, usage);
    if (early) keepDisplayToolResult(reply, early, ctx.secrets);
  }
  // A call that finished before this event was handled started its measured duration earlier.
  const earlyEnd = early && Date.parse(reply.toolFinishedAt.get(event.executionId) ?? "");
  const startedAt = new Date(
    early && earlyEnd ? earlyEnd - Math.max(0, early.durationMs) : Date.now(),
  ).toISOString();
  // A batch already shows each of its actions as a step of its own.
  const display =
    stepNamesForDisplay.length === 1
      ? toolStepDisplay(event, (name) => ctx.tools.connector.get(name), ctx.secrets)
      : {};
  reply.toolCalls.push(
    ...stepNamesForDisplay.map((name) => ({
      label: toolStepLabel(name),
      executionId: event.executionId,
      ...(event.viaCodeMode ? { viaCodeMode: true as const } : {}),
      ...(ownStep ? { tool: event.name } : {}),
      startedAt,
      ...display,
    })),
  );
}

/**
 * The reply step's timing and what it shows, including a finish recorded while the call event
 * was waiting.
 */
function callStepPayload(reply: RunContext["state"]["reply"], executionId: string) {
  const call = reply.toolCalls.find((candidate) => candidate.executionId === executionId);
  const finishedAt = reply.toolFinishedAt.get(executionId);
  return {
    ...(call?.startedAt ? { startedAt: call.startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(call?.title ? { title: call.title } : {}),
    ...(call?.detail ? { detail: call.detail } : {}),
    ...(reply.toolPictures?.has(executionId)
      ? { pictures: reply.toolPictures.get(executionId) }
      : {}),
  };
}

/** Show the tool step, stop a repeating loop, and run the tool for scripted runtimes. */
export async function onToolCalled(ctx: RunContext, event: RuntimeEvent<"tool">): Promise<boolean> {
  const { deps, run, runId, bot, thread } = ctx;
  const { reply } = ctx.state;
  // Preserve event ordering when the throttle still holds recent narration: the
  // client must see that text before the tool call it describes.
  await flushProgress(ctx);
  // The call a paused turn resumes on already shows as a step in the reply it saved.
  const newTool = !reply.toolCalls.some((call) => call.executionId === event.executionId);
  const stepLabel =
    event.name === USER_COMPUTER_SHELL_TOOL
      ? await userComputerShellStepLabel(ctx, event.args)
      : undefined;
  if (newTool) showToolStep(ctx, event, stepLabel);
  // Text before ask_user stays pending: the run pauses next, and the question needs it. So does
  // text before a group handoff, which the handoff posts (see message_group).
  const heldNote =
    event.name === "message_user" ||
    event.name === "ask_user" ||
    (event.name === "message_group" && thread.groupId)
      ? undefined
      : await publishMidTurnNarration(ctx, { timelineStep: newTool });
  // A step without a note of its own replaces the earlier one in the live view, so its status
  // lines show again.
  if (typeof heldNote !== "string") reply.narrationStatus = undefined;
  reply.assistantTurnText = "";
  reply.textSinceLastStep = "";
  reply.assistantTurnBreakPending = true;
  await deps.events.append({
    spaceId: run.spaceId,
    threadId: thread.id,
    botId: bot.id,
    type: "agent.tool.called",
    runId,
    payload: {
      name: event.name,
      executionId: event.executionId,
      ...(stepLabel ? { stepLabel } : {}),
      ...(heldNote && typeof heldNote !== "string" ? heldNote : {}),
      ...callStepPayload(reply, event.executionId),
    },
  });
  await showNarrationStatus(ctx, heldNote);
  tryFlushPendingTools(reply);
  // A call can finish before or after its own event is handled, so its result is read here.
  const { toolCallStreak: streak, toolResults } = ctx.state;
  const previousResult = streak.executionId ? toolResults.get(streak.executionId) : undefined;
  const loopGuard = advanceToolCallLoopGuard(
    streak,
    event.name,
    event.args,
    previousResult,
    event.response,
  );
  // The refusal the previous call of the streak got, read before this call can add its own.
  const previousRefusal = streak.executionId
    ? ctx.state.toolRefusals?.get(streak.executionId)
    : undefined;
  // A call from the same response as the streak's last one leaves it as it was.
  if (loopGuard.streak !== streak) {
    if (streak.executionId) {
      toolResults.delete(streak.executionId);
      ctx.state.toolRefusals?.delete(streak.executionId);
    }
    ctx.state.toolCallStreak = { ...loopGuard.streak, executionId: event.executionId };
  }
  ctx.state.overLimitActionCalls = advanceOverLimitActionCalls(
    ctx.state.overLimitActionCalls,
    event.name,
    event.args,
  );
  if (
    loopGuard.stuck ||
    ctx.state.overLimitActionCalls >= MAX_CONSECUTIVE_OVER_LIMIT_ACTION_CALLS
  ) {
    // An action-limit stop is not about the previous call, which may be another tool's.
    await stopStuckToolLoop(ctx, event.name, loopGuard.stuck ? previousRefusal : undefined);
    return true;
  }
  nudgeRepeatingCalls(ctx, event.name);
  if (!ctx.scripted) return false;
  const startedAt = Date.now();
  const audit = { spaceId: run.spaceId, threadId: thread.id, botId: bot.id, runId };
  try {
    const result = await applyTool(ctx, event.name, event.args, event.executionId);
    toolResults.set(event.executionId, toolResultFingerprint(result));
    const completion = toolCompletionFromResult(
      { name: event.name, executionId: event.executionId, durationMs: Date.now() - startedAt },
      result,
    );
    const outcome = toolCompletionOutcome(completion);
    const finishedAt = outcome ? new Date().toISOString() : undefined;
    if (outcome) reply.toolOutcomes.set(event.executionId, outcome);
    if (finishedAt) reply.toolFinishedAt.set(event.executionId, finishedAt);
    keepToolStepResult(reply, completion, ctx.secrets);
    keepDisplayToolResult(reply, completion, ctx.secrets);
    await appendToolCompletionAudit(deps, audit, completion, ctx.secrets, finishedAt, {
      refused: refusalCode(result) !== undefined,
      pictures: await keepStepPictures(ctx, completion),
    });
    return isToolPauseResult(result);
  } catch (error) {
    const finishedAt = new Date().toISOString();
    reply.toolOutcomes.set(event.executionId, "failed");
    reply.toolFinishedAt.set(event.executionId, finishedAt);
    await appendToolCompletionAudit(
      deps,
      audit,
      {
        name: event.name,
        executionId: event.executionId,
        durationMs: Date.now() - startedAt,
        error,
      },
      ctx.secrets,
      finishedAt,
    );
    throw error;
  }
}

/**
 * A long run of calls that keep succeeding is usually one-at-a-time stepping or polling: tell the
 * model, at its next turn boundary, to batch, wait or change approach before the guard stops it.
 */
export function nudgeRepeatingCalls(ctx: Pick<RunContext, "state">, toolName: string) {
  const { state } = ctx;
  const nudge = loopGuardNudge(state.toolCallStreak);
  if (nudge.level > (state.loopGuardNudges ?? 0)) {
    state.runNotes ??= [];
    state.runNotes.push(loopGuardNudgePrompt(toolName, nudge.kind, nudge.count));
  }
  state.loopGuardNudges = nudge.level;
}

/** The model keeps repeating the same call: finish the run with what it has and say why. */
async function stopStuckToolLoop(ctx: RunContext, toolName: string, refusal?: ToolRefusal) {
  const { deps, run, runId, bot, thread, workerId, fence } = ctx;
  const { reply } = ctx.state;
  // Otherwise the model keeps calling tools while the stop is saved. The run's own signal stays
  // live, so the save still finishes.
  ctx.runtimeAbortController.abort();
  ctx.tools.approvedReplays.assertDrained();
  flushPendingTools(reply);
  await Promise.all([saveLatestStepScreenshot(ctx), settleStepPictures(ctx)]);
  // Calls that had not finished when the loop was stopped never ran to the end.
  reply.messageSegments = withReplyToolOutcomes(reply, "stopped");
  if (!(await renewRunLease(deps, runId, workerId, fence))) return;
  if (reply.messageSegments.length > 0) {
    await publishMessage(deps, run, "bot", redactBlocks(reply.messageSegments, ctx.secrets));
  }
  await ctx.computer.checkpoint.flush();
  ctx.state.terminalCheckpointComplete = true;
  const overLimit = ctx.state.overLimitActionCalls;
  const humanName = humanizeToolName(toolName);
  const stuckText =
    overLimit >= MAX_CONSECUTIVE_OVER_LIMIT_ACTION_CALLS
      ? overLimitStopText(humanName, overLimit)
      : loopGuardStopText(humanName, ctx.state.toolCallStreak);
  await ctx.settleRunningHelpers();
  const retention = await prepareConversationRetention(ctx);
  const stopped = await deps.events.finalizeRun({
    spaceId: run.spaceId,
    threadId: thread.id,
    botId: bot.id,
    runId,
    taskId: run.taskId,
    attemptId: ctx.attempt.id,
    leaseOwner: workerId,
    leaseFence: fence,
    ...(run.trigger === "routine"
      ? { outcome: "failed" as const, error: stuckText }
      : {
          outcome: "completed" as const,
          enqueueReplyBackups: retention?.enqueue,
          blocks: isBackgroundRunTrigger(run.trigger)
            ? []
            : [{ kind: "text" as const, text: stuckText }],
        }),
  });
  if (!stopped) return;
  retention?.start();
  const stoppedForOverLimit = overLimit >= MAX_CONSECUTIVE_OVER_LIMIT_ACTION_CALLS;
  const loop = loopGuardStop(ctx.state.toolCallStreak);
  logLoopGuardStop(
    {
      spaceId: run.spaceId,
      threadId: thread.id,
      botId: bot.id,
      runId,
      trigger: run.trigger,
    },
    {
      tool: toolName,
      reason: stoppedForOverLimit
        ? "over_limit_actions"
        : loop.kind === "same_result"
          ? "repeated_results"
          : "repeated_calls",
      count: stoppedForOverLimit ? overLimit : loop.count,
      failures: ctx.state.toolCallStreak.failures ?? 0,
      ...(refusal ? { refusal } : {}),
    },
    ctx.secrets,
  );
  ctx.stopHeartbeatAfterCompletion();
  if (run.trigger === "routine" && !stopped.continuationRunId) {
    await finishFailedRun(ctx, stuckText);
  }
  await enqueueSteeringContinuation(deps, stopped.continuationRunId);
  if (run.trigger === "bot_message") {
    await returnBotMessageOutcome(
      deps,
      { ...run, sourceMessageId: run.sourceMessageId },
      { id: bot.id, name: bot.name },
      stuckText,
      "result",
    ).catch((error) => getLogger().error("bot message loop-guard return", error));
  }
  ctx.abortController.abort();
}
