import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { ThreadMessage, ToolUsageCall } from "@rakazo/contracts";
import type { ToolActivityTiming } from "@rakazo/core";
import {
  formatCompactDuration,
  stepsBlockTiming,
  toolActivityStamp,
  toolCallStamp,
} from "@rakazo/core";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@rakazo/ui-web/components/ui/collapsible";
import { ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { toolStepCount } from "../../lib/chat/tool-activity-view";
import { toolKind } from "../../lib/chat/tool-kind";
import { StampTime, stampClockText } from "./StampTime";
import { ToolKindDots } from "./ToolKindDots";

type GroupUsage = readonly (readonly (ToolUsageCall | null)[])[];
type LoadUsage = () => Promise<GroupUsage | null>;
type UsageState =
  | { status: "unloaded" | "loading" | "unavailable" | "failed" }
  | { status: "loaded"; groups: GroupUsage };

type ToolStep = Extract<ThreadMessage["blocks"][number], { kind: "steps" }>["steps"][number];

/** While a run is live, only the most recent steps are listed so a long run does not push the chat down. */
export const LIVE_TOOL_STEP_WINDOW = 6;

/** How often a live list re-checks whether a running call has crossed the slow-call threshold. */
const LIVE_STAMP_TICK_MS = 15_000;

/** Clocks for this step's own slow calls; a repeat row never gets one for its combined time. */
function SlowCallStamps({
  step,
  now,
  headerClock,
}: {
  step: ToolStep;
  now: number;
  headerClock?: string;
}) {
  const { t } = useLingui();
  const calls = step.callTimes ?? [];
  const stamps = calls.flatMap((call, index) => {
    const at = toolCallStamp(call, now);
    if (!at) return [];
    const running = !call.finishedAt;
    const duration = formatCompactDuration(
      new Date(running ? now : (call.finishedAt as string)).getTime() -
        new Date(call.startedAt as string).getTime(),
    );
    return [{ index, at, running, duration }];
  });
  if (stamps.length === 0) return null;
  return (
    <div className="ms-5 space-y-0.5" data-testid="tool-call-stamps">
      {stamps.map(({ index, at, running, duration }) => (
        <div
          key={index}
          className="flex items-center gap-2 text-label leading-5 text-muted-foreground"
        >
          {step.count > 1 ? (
            <span>
              <Trans>Call {index + 1}</Trans>
            </span>
          ) : null}
          {duration ? <span>{duration}</span> : null}
          {headerClock && stampClockText(at) === headerClock ? null : (
            <StampTime at={at} label={running ? t`Started at` : t`Finished at`} />
          )}
        </div>
      ))}
    </div>
  );
}

export function ToolSteps({
  steps,
  currentIndex,
  limit,
  headerClock,
  openRows,
  onToggleRow,
  usage,
}: {
  steps: readonly ToolStep[];
  currentIndex?: number;
  headerClock?: string;
  openRows?: ReadonlySet<number>;
  onToggleRow?: (index: number) => void;
  usage?: UsageState;
  /** Show only the last `limit` steps, with a count of the earlier ones above them. */
  limit?: number;
}) {
  const now = useNow(currentIndex !== undefined ? LIVE_STAMP_TICK_MS : null);
  const hidden = limit !== undefined && steps.length > limit ? steps.length - limit : 0;
  const shown = hidden > 0 ? steps.slice(hidden) : steps;
  return (
    <div className="space-y-0.5" data-testid="tool-rows">
      {hidden > 0 ? (
        <div className="text-label leading-5 text-muted-foreground" data-testid="tool-rows-hidden">
          <Plural value={hidden} one="+# earlier step" other="+# earlier steps" />
        </div>
      ) : null}
      {shown.map((step, offset) => {
        const index = hidden + offset;
        const isCurrent = index === currentIndex;
        const open = openRows?.has(index) ?? false;
        const Row = onToggleRow ? "button" : "div";
        return (
          <Fragment key={index}>
            {step.milestone ? (
              <div
                className="flex min-w-0 items-baseline gap-2 py-1 text-body-sm font-medium text-foreground"
                data-testid="run-progress-milestone"
              >
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 self-center rounded-full bg-muted-foreground"
                />
                <span dir="auto" className="min-w-0 break-words">
                  {step.milestone}
                </span>
              </div>
            ) : null}
            {step.note ? (
              <div className="py-1 text-body-sm text-foreground/75" data-testid="tool-step-note">
                <ChatMarkdown>{step.note}</ChatMarkdown>
              </div>
            ) : null}
            <Row
              type={onToggleRow ? "button" : undefined}
              aria-expanded={onToggleRow ? open : undefined}
              onClick={onToggleRow ? () => onToggleRow(index) : undefined}
              className="flex w-full min-w-0 items-center gap-2 rounded-sm text-start leading-5 focus-visible:outline focus-visible:outline-ring"
              data-tool-kind={toolKind(step.label)}
              data-tool-failed={step.outcomes?.failed ? true : undefined}
            >
              <span
                className={`text-label ${
                  isCurrent
                    ? "text-warning motion-safe:animate-[rkPulse_1.2s_ease-in-out_infinite]"
                    : "text-success"
                }`}
              >
                {isCurrent ? "◷" : "✓"}
              </span>
              <span
                className={`min-w-0 flex-1 truncate text-body-sm ${
                  isCurrent ? "text-foreground" : "text-muted-foreground"
                }`}
                title={step.label}
              >
                {step.label}
                {step.count > 1 ? ` ×${step.count}` : ""}
              </span>
              {onToggleRow ? (
                <ChevronRight
                  aria-hidden
                  className={`size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform ${open ? "rotate-90" : ""}`}
                />
              ) : null}
            </Row>
            {open ? (
              <ToolUsageCalls
                step={step}
                calls={usage?.status === "loaded" ? usage.groups[index] : undefined}
                status={usage?.status}
              />
            ) : null}
            <SlowCallStamps step={step} now={now} headerClock={headerClock} />
          </Fragment>
        );
      })}
    </div>
  );
}

function ToolUsageCalls({
  step,
  calls,
  status,
}: {
  step: ToolStep;
  calls?: readonly (ToolUsageCall | null)[];
  status?: UsageState["status"];
}) {
  const { t } = useLingui();
  return (
    <ol className="ms-5 space-y-1 border-s border-border ps-2 text-label text-muted-foreground">
      {Array.from({ length: step.count }, (_, index) => {
        const times = step.callTimes?.[index];
        const call = calls?.[index];
        return (
          <li key={index} className="min-w-0" data-testid="tool-usage-call">
            <div className="flex flex-wrap items-center gap-x-2">
              <span>
                <Trans>Call {index + 1}</Trans>
              </span>
              {call?.outcome === "succeeded" ? (
                <Trans>Succeeded</Trans>
              ) : call?.outcome === "failed" ? (
                <Trans>Failed</Trans>
              ) : null}
              {times?.startedAt ? <StampTime at={times.startedAt} label={t`Started at`} /> : null}
              {times?.finishedAt ? (
                <StampTime at={times.finishedAt} label={t`Finished at`} />
              ) : null}
            </div>
            {call?.arguments ? <ToolUsageText label={t`Arguments`} text={call.arguments} /> : null}
            {call?.result ? <ToolUsageText label={t`Result`} text={call.result} /> : null}
          </li>
        );
      })}
      {status === "loading" ? (
        <li>
          <Trans>Loading call details…</Trans>
        </li>
      ) : null}
      {status === "failed" ? (
        <li>
          <Trans>Could not load call details. Reopen to retry.</Trans>
        </li>
      ) : null}
    </ol>
  );
}

function ToolUsageText({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-1">
      <div>{label}</div>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all" dir="auto">
        {text}
      </pre>
    </div>
  );
}

/**
 * The tool-activity card. It starts open while the run is live and folds when the run
 * ends. The keyed default keeps manual toggles until the run changes phase.
 */
export function ToolActivityDisclosure({
  live,
  durationMs,
  steps,
  timing,
  loadUsage,
}: {
  live: boolean;
  durationMs?: number;
  steps: readonly ToolStep[];
  /** The group's lifecycle; without it (older records) the header shows no clock. */
  timing?: ToolActivityTiming;
  loadUsage?: LoadUsage;
}) {
  return (
    <ToolActivityGroup
      key={live ? "working" : "actions"}
      {...{ live, durationMs, steps, timing, loadUsage }}
    />
  );
}

function ToolActivityGroup({
  live,
  durationMs,
  steps,
  timing,
  loadUsage,
}: Parameters<typeof ToolActivityDisclosure>[0]) {
  const [groupOpen, setGroupOpen] = useState(live);
  const [openRows, setOpenRows] = useState<ReadonlySet<number>>(() => new Set());
  const [showAllRows, setShowAllRows] = useState(false);
  const [usage, setUsage] = useState<UsageState>({ status: "unloaded" });
  const requestUsage = () => {
    if (!loadUsage || (usage.status !== "unloaded" && usage.status !== "failed")) return;
    setUsage({ status: "loading" });
    void loadUsage().then(
      (groups) => setUsage(groups ? { status: "loaded", groups } : { status: "unavailable" }),
      () => setUsage({ status: "failed" }),
    );
  };
  const allOpen = steps.length > 0 && openRows.size === steps.length;
  const toggleRow = (index: number) => {
    if (!openRows.has(index)) requestUsage();
    setOpenRows((previous) => {
      const next = new Set(previous);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  };
  const { t } = useLingui();
  const stamp = timing ? toolActivityStamp(timing) : null;
  const duration = formatCompactDuration(durationMs);
  const toolCount = toolStepCount(steps);
  const headerClock = toolCount === 1 && stamp ? stampClockText(stamp.at) : undefined;
  return (
    <Collapsible
      open={groupOpen}
      onOpenChange={setGroupOpen}
      data-testid="tool-activity"
      data-live={live || undefined}
      className="group"
    >
      <div className="flex flex-wrap items-center gap-x-1">
        <CollapsibleTrigger
          className={`flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-md py-0.5 pe-1.5 text-body-sm font-medium outline-none hover:text-foreground/75 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
            live ? "text-foreground/75" : "text-muted-foreground"
          }`}
        >
          <ChevronRight
            aria-hidden
            size={14}
            strokeWidth={1.8}
            className="transition-transform duration-150 group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
          <span className="flex items-center gap-2">
            <span>{live ? <Trans>Working…</Trans> : <Trans>Done</Trans>}</span>
            <span>
              <Plural value={toolCount} one="# tool" other="# tools" />
            </span>
            {!live && duration ? <span>{duration}</span> : null}
            {stamp ? (
              <StampTime
                at={stamp.at}
                label={
                  stamp.kind === "started"
                    ? t`Started at`
                    : stamp.kind === "stopped"
                      ? t`Stopped at`
                      : t`Finished at`
                }
              />
            ) : null}
            {!live ? <ToolKindDots steps={steps} /> : null}
          </span>
        </CollapsibleTrigger>
        {groupOpen && steps.length ? (
          <button
            type="button"
            className="rounded-sm px-1 text-label text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-ring"
            onClick={() => {
              if (!allOpen) {
                requestUsage();
                setShowAllRows(true);
              }
              setOpenRows(allOpen ? new Set() : new Set(steps.map((_, index) => index)));
            }}
          >
            {allOpen ? <Trans>Collapse all</Trans> : <Trans>Expand all</Trans>}
          </button>
        ) : null}
      </div>
      <CollapsibleContent hiddenUntilFound>
        <div className="ms-[7px] mt-0.5 border-s border-border ps-3" data-tool-rail>
          <ToolSteps
            steps={steps}
            currentIndex={live ? steps.length - 1 : undefined}
            limit={live && !showAllRows ? LIVE_TOOL_STEP_WINDOW : undefined}
            headerClock={headerClock}
            openRows={openRows}
            onToggleRow={toggleRow}
            usage={usage}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A tools-only message: a plain muted line between messages, not a chat bubble.
 */
export function StandaloneToolActivity({
  live,
  steps,
  durationMs,
  timing,
  loadUsage,
}: {
  live: boolean;
  steps: readonly ToolStep[];
  durationMs?: number;
  timing?: ToolActivityTiming;
  loadUsage?: LoadUsage;
}) {
  return (
    <div className="flex justify-start" dir="ltr" data-testid="tool-activity-line">
      <div className="max-w-full min-w-0 ps-1">
        <ToolActivityDisclosure
          live={live}
          durationMs={durationMs}
          steps={steps}
          timing={timing}
          loadUsage={loadUsage}
        />
      </div>
    </div>
  );
}

/** A bot message whose only visible blocks are tool cards: one slim line per card, no bubble. */
export function ToolOnlyNarration({
  blocks,
  live,
  usageForBlock,
}: {
  blocks: readonly ThreadMessage["blocks"][number][];
  live: boolean;
  usageForBlock?: (
    block: Extract<ThreadMessage["blocks"][number], { kind: "steps" }>,
  ) => LoadUsage | undefined;
}) {
  return (
    <>
      {blocks.map((block, i) =>
        block.kind === "steps" ? (
          <StandaloneToolActivity
            key={i}
            live={live}
            steps={block.steps}
            durationMs={block.durationMs}
            timing={stepsBlockTiming(block, live)}
            loadUsage={usageForBlock?.(block)}
          />
        ) : null,
      )}
    </>
  );
}
