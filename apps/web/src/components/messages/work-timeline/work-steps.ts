import type { MessageBlock } from "@rakazo/contracts";
import type { ToolActivityTiming } from "@rakazo/core";
import { appendToolStep, liveMessageComposing, stepsBlockTiming } from "@rakazo/core";
import type { ToolKind } from "../../../lib/chat/tool-kind";
import { toolKind } from "../../../lib/chat/tool-kind";

type ToolStep = Extract<MessageBlock, { kind: "steps" }>["steps"][number];

/** One line of the timeline: a tool call, or a run of identical ones. */
export type WorkStep = {
  kind: ToolKind;
  /** The tool's own name, always there. */
  label: string;
  /** What it was doing, in words; newer servers send it. */
  title?: string;
  /** The whole command it ran. */
  detail?: string;
  count: number;
  /** Which of the work's tool steps its calls come from, and where in it they start. */
  source: { step: number; from: number };
  startedAt?: string;
  finishedAt?: string;
  /** Failures are counted for a whole tool step, so its last line tells how many of them. */
  failed?: { count: number; of: number };
  milestone?: string;
  note?: string;
};

/** Everything the bot did for one reply, taken out of its blocks. */
export type Work = {
  steps: WorkStep[];
  reasoning: string;
  /** While live: the bot's own words about what it does next. */
  note?: string;
  /** While live: the bot writes to the chat, be it its answer or a line before the next step. */
  writing?: boolean;
  /** How the finished work ended, and when. */
  timing?: ToolActivityTiming;
  durationMs?: number;
  /** Pictures its steps looked at, each once, oldest first. */
  pictures: string[];
};

/** A reply this long, or with a second paragraph, is the answer rather than a line before a step. */
const REPLY_MIN_CHARS = 240;

const isWork = (block: MessageBlock) => block.kind === "steps" || block.kind === "reasoning";

/** Whether a message has any work to show, without gathering it. */
export function hasWork(blocks: readonly MessageBlock[]): boolean {
  return blocks.some(
    (block) => isWork(block) || (block.kind === "progress" && block.pendingToolNames?.length),
  );
}

export function workOf(blocks: readonly MessageBlock[], showReasoning: boolean): Work | null {
  const groups = blocks.filter((block) => block.kind === "steps");
  const tail = blocks.at(-1);
  // A call made mid-sentence waits for the sentence's end to join the steps, yet already runs.
  const waiting = tail?.kind === "progress" ? tail : undefined;
  const tools = (waiting?.pendingToolNames ?? []).reduce<ToolStep[]>(
    (all, name, index) => appendToolStep(all, name, { call: waiting?.pendingToolCalls?.[index] }),
    groups.flatMap((block) => block.steps),
  );
  const steps = tools.flatMap((step, index) => rows(step, index));
  const reasoning = showReasoning
    ? blocks
        .flatMap((block) => (block.kind === "reasoning" ? [block.reasoning] : []))
        .join("\n\n")
        .trim()
    : "";
  if (steps.length === 0 && !reasoning) return null;
  return {
    steps,
    reasoning,
    pictures: picturesOf(tools),
    ...(waiting?.note ? { note: waiting.text } : {}),
    ...(liveMessageComposing(blocks) ? { writing: true } : {}),
    ...(tools.length > 0
      ? { timing: stepsBlockTiming({ kind: "steps", steps: tools }, false) }
      : {}),
    ...(groups.length === 1 ? { durationMs: groups[0]!.durationMs } : {}),
  };
}

function picturesOf(steps: readonly ToolStep[]): string[] {
  return [
    ...new Set(
      steps.flatMap((step) => step.callTimes?.flatMap((call) => call.pictures ?? []) ?? []),
    ),
  ];
}

/** The pictures a message's steps looked at. */
export function stepPictures(blocks: readonly MessageBlock[]): string[] {
  return picturesOf(blocks.flatMap((block) => (block.kind === "steps" ? block.steps : [])));
}

/** The blocks left for the message itself once its work has its own place. */
export function withoutWork(blocks: readonly MessageBlock[]): MessageBlock[] {
  return blocks.filter((block) => !isWork(block));
}

/** Whether a live message has begun its answer, so its work can fold away. */
export function replyUnderway(blocks: readonly MessageBlock[]): boolean {
  const tail = blocks.at(-1);
  if (!liveMessageComposing(blocks) || tail?.kind !== "progress") return false;
  const text = tail.text.trim();
  return text.length >= REPLY_MIN_CHARS || /\n\s*\n/.test(text);
}

function rows(step: ToolStep, source: number): WorkStep[] {
  const { label, count, outcomes, milestone, note } = step;
  const own: WorkStep[] = [];
  for (let index = 0; index < count; index += 1) {
    const call = step.callTimes?.[index];
    const last = own.at(-1);
    if (last && last.title === call?.title && last.detail === call?.detail) {
      last.count += 1;
      last.finishedAt = call?.finishedAt;
    } else {
      own.push({
        kind: toolKind(label),
        label,
        title: call?.title,
        detail: call?.detail,
        count: 1,
        source: { step: source, from: index },
        startedAt: call?.startedAt,
        finishedAt: call?.finishedAt,
      });
    }
  }
  const last = own.at(-1);
  if (last && outcomes?.failed) last.failed = { count: outcomes.failed, of: count };
  if (own[0]) Object.assign(own[0], milestone && { milestone }, note && { note });
  return own;
}

/** The line's own words: its title, else the first line of its command, else the tool's name. */
export function stepHeading(step: WorkStep): string {
  return step.title ?? step.detail?.split("\n", 1)[0] ?? step.label;
}

export function stepDurationMs(step: WorkStep, now: number): number | null {
  const started = Date.parse(step.startedAt ?? "");
  const ended = step.finishedAt ? Date.parse(step.finishedAt) : now;
  return Number.isFinite(started) && Number.isFinite(ended) ? Math.max(0, ended - started) : null;
}
