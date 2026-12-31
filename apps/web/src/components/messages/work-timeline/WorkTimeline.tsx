import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useNow, useTypedText } from "@rakazo/chat-ui/hooks";
import { ChatMarkdown, ChatReasoningMarkdown } from "@rakazo/chat-ui/web";
import type { ToolUsageCall } from "@rakazo/contracts";
import { formatCompactDuration, toolActivityStamp, toolCallStamp } from "@rakazo/core";
import { CopyTextFallback, useCopyText } from "@rakazo/ui-web";
import { Check, ChevronRight, Copy } from "lucide-react";
import type { ReactNode } from "react";
import {
  Component,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { webLogoAvatarActivity } from "../../../lib/bots/logo-avatar-activity";
import type { ToolKind } from "../../../lib/chat/tool-kind";
import {
  stepDetailsPreference,
  typingEffectPreference,
} from "../../../lib/preferences/chat-style-prefs";
import { useEventListener } from "../../../lib/use-event-listener";
import { StampTime, stampClockText } from "../StampTime";
import type { ShellToken } from "./shell-tokens";
import type { FoldStart } from "./work-motion";
import { captureFold, clearFold, playFold } from "./work-motion";
import type { Work, WorkStep } from "./work-steps";
import { stepDurationMs, stepHeading } from "./work-steps";

/** While the bot works only its latest steps are listed, so a long run does not fill the chat. */
export const LIVE_STEP_WINDOW = 8;

/** How much of an untitled command stands in for its title. */
const HEADING_MAX_CHARS = 100;

/** What each call of each tool step was given and returned. */
type StepUsage = readonly (readonly (ToolUsageCall | null)[])[];
type LoadUsage = () => Promise<StepUsage | null>;
type UsageState =
  | { status: "unloaded" | "loading" | "unavailable" | "failed" }
  | { status: "loaded"; steps: StepUsage };

const subscribeToNoRun = () => () => {};

/** Whether the run is thinking now, as opposed to running a tool or writing. */
function useRunThinking(run?: { threadId: string; runId: string }) {
  return useSyncExternalStore(
    run ? webLogoAvatarActivity.subscribe : subscribeToNoRun,
    () => !!run && webLogoAvatarActivity.isRunThinking(run.threadId, run.runId),
    () => false,
  );
}

/** A short command without a title is its own heading; a longer one is cut there and shown below. */
function stepCommand(step: WorkStep): string | undefined {
  const { detail } = step;
  return detail && (step.title || detail.length > HEADING_MAX_CHARS || detail.includes("\n"))
    ? detail
    : undefined;
}

/** With code folded away, an untitled command goes by its tool's name instead of its first line. */
function shownHeading(step: WorkStep, details: boolean): string {
  return details ? stepHeading(step) : (step.title ?? step.label);
}

/** Reads the layout just before React changes it, which a function component cannot do. */
class BeforeFold extends Component<{ open: boolean; capture: () => void }> {
  override getSnapshotBeforeUpdate(previous: { open: boolean }) {
    if (previous.open && !this.props.open) this.props.capture();
    return null;
  }
  override componentDidUpdate() {}
  override render() {
    return null;
  }
}

/**
 * What the bot does for a reply, as a timeline: every step stays listed by its title, and a click
 * opens its thinking and the whole command (or the current one opens by itself, if that is on in
 * Settings). Once the reply begins it folds into one line, which opens the same list again. The
 * pictures the bot looked at stay in view either way.
 */
export function WorkTimeline({
  work,
  live,
  replying = false,
  finishedAt,
  face,
  pictures,
  loadUsage,
  latestRun,
}: {
  work: Work;
  live: boolean;
  /** While live: the answer itself has begun. */
  replying?: boolean;
  /** When the reply was published; the work's time runs from its first step to here. */
  finishedAt?: string;
  /** The working bot, where no name stands above the message. */
  face?: ReactNode;
  /** What the bot looked at, drawn under the first line. */
  pictures?: ReactNode;
  /** Fetches what each of a finished reply's tool steps was given and returned. */
  loadUsage?: LoadUsage;
  /** While live: the run, to tell when it is thinking. */
  latestRun?: { threadId: string; runId: string };
}) {
  const { t } = useLingui();
  const root = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const panelId = useId();
  // One shared 1s clock for both Header and Steps so live timelines tick in lockstep.
  const now = useNow(live ? 1_000 : null);
  const details = stepDetailsPreference.use();
  // Before the first step there is only thinking to show, which the first line already says.
  const folded = !live || replying || (!details && work.steps.length === 0);
  // A click decides until the work moves on to its next phase.
  const [choice, setChoice] = useState<{ folded: boolean; open: boolean } | null>(null);
  const open = choice?.folded === folded ? choice.open : !folded;

  const start = useRef<{ from: FoldStart; fly: boolean } | null>(null);
  const capture = () => {
    const from = root.current && captureFold(root.current);
    start.current = from ? { from, fly: choice?.folded !== folded } : null;
  };
  useLayoutEffect(() => {
    // Closed steps stay findable with the browser's own search, which opens them.
    if (open) {
      panel?.removeAttribute("hidden");
      if (root.current) clearFold(root.current);
    } else panel?.setAttribute("hidden", "until-found");
    const fold = start.current;
    start.current = null;
    // After this commit's effects, so the chat has scrolled to its final place; still before paint.
    if (fold)
      queueMicrotask(() => {
        if (root.current?.isConnected) playFold(root.current, fold.from, fold.fly);
      });
  }, [open, panel]);
  useEventListener(panel, "beforematch", () => setChoice({ folded, open: true }));

  return (
    <div
      ref={root}
      data-testid="tool-activity"
      data-live={live || undefined}
      className="relative w-full min-w-0 max-w-full"
    >
      <BeforeFold open={open} capture={capture} />
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setChoice({ folded, open: !open })}
        className="flex min-h-7 w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md py-0.5 pe-1.5 text-start text-body font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {live && face ? face : null}
        <Header
          work={work}
          live={live}
          now={now}
          replying={replying}
          open={open}
          finishedAt={finishedAt}
        />
      </button>
      {live ? (
        <span role="status" className="sr-only">
          {work.steps.length > 0 ? shownHeading(work.steps.at(-1)!, details) : t`Thinking…`}
        </span>
      ) : null}
      <div ref={setPanel} id={panelId}>
        <Steps
          work={work}
          live={live}
          now={now}
          details={details}
          loadUsage={loadUsage}
          latestRun={latestRun}
        />
      </div>
      {pictures}
    </div>
  );
}

function Header({
  work: { steps, timing, durationMs },
  live,
  now,
  replying,
  open,
  finishedAt,
}: {
  work: Work;
  live: boolean;
  now: number;
  replying: boolean;
  open: boolean;
  finishedAt?: string;
}) {
  const { t } = useLingui();
  const [seenAt] = useState(Date.now);
  const toolCount = steps.reduce((total, step) => total + step.count, 0);
  const first = Date.parse(steps[0]?.startedAt ?? "");
  const started = live && !(first < seenAt) ? seenAt : first;
  const total = live
    ? Math.floor((now - started) / 1_000) * 1_000
    : (durationMs ?? (finishedAt ? Date.parse(finishedAt) - started : Number.NaN));
  const elapsed = total === 0 && live ? null : formatCompactDuration(total);
  const stamp = !live && timing ? toolActivityStamp(timing) : null;
  return (
    <>
      <ChevronRight
        aria-hidden
        size={14}
        strokeWidth={1.8}
        className={`shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
      />
      <span data-work-label className="flex flex-wrap items-center gap-x-2">
        {live ? (
          <span
            key={replying ? "reply" : steps.length > 0 ? "work" : "think"}
            className="text-shimmer"
          >
            {replying ? (
              <Trans>Replying…</Trans>
            ) : steps.length > 0 ? (
              <Trans>Working…</Trans>
            ) : (
              <Trans>Thinking…</Trans>
            )}
          </span>
        ) : (
          <span>{steps.length > 0 ? <Trans>Done</Trans> : <Trans>Reasoning</Trans>}</span>
        )}
        {steps.length === 0 ? null : live && !replying ? (
          <span className="tabular-nums">
            <Trans>step {toolCount}</Trans>
          </span>
        ) : (
          <span>
            <Plural value={toolCount} one="# tool" other="# tools" />
          </span>
        )}
        {elapsed ? <span className="font-normal tabular-nums">{elapsed}</span> : null}
        {stamp ? (
          <StampTime
            at={stamp.at}
            label={stamp.kind === "stopped" ? t`Stopped at` : t`Finished at`}
          />
        ) : null}
      </span>
      {live && !replying ? null : <KindDots steps={steps} />}
    </>
  );
}

/** One dot for each kind of tool the work used: where the steps' own dots land. */
function KindDots({ steps }: { steps: readonly WorkStep[] }) {
  const { t } = useLingui();
  const names: Record<ToolKind | "failed", string> = {
    shell: t`Terminal`,
    web: t`Web`,
    computer: t`Computer`,
    files: t`Files`,
    memory: t`Memory`,
    other: t`Other tools`,
    failed: t`Failed`,
  };
  const kinds: (ToolKind | "failed")[] = [...new Set(steps.map((step) => step.kind))];
  if (steps.some((step) => step.failed)) kinds.push("failed");
  if (kinds.length === 0) return null;
  return (
    <span className="flex items-center gap-1">
      {kinds.map((kind) => (
        <span
          key={kind}
          data-step-kind={kind}
          data-work-target={kind}
          role="img"
          aria-label={names[kind]}
          className="size-2 rounded-full bg-(--step)"
        />
      ))}
    </span>
  );
}

function Steps({
  work,
  live,
  now,
  details,
  loadUsage,
  latestRun,
}: {
  work: Work;
  live: boolean;
  now: number;
  /** The running step opens by itself. */
  details: boolean;
  loadUsage?: LoadUsage;
  latestRun?: { threadId: string; runId: string };
}) {
  const { steps, note } = work;
  const typing = typingEffectPreference.use();
  const reasoning = useTypedText(work.reasoning, typing && live && details);
  const thinking = useRunThinking(latestRun);
  const [all, setAll] = useState(false);
  const [thinkingShown, setThinkingShown] = useState(false);
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set());
  const [usage, setUsage] = useState<UsageState>({ status: "unloaded" });

  const requestUsage = () => {
    if (!loadUsage || (usage.status !== "unloaded" && usage.status !== "failed")) return;
    setUsage({ status: "loading" });
    void loadUsage().then(
      (loaded) =>
        setUsage(loaded ? { status: "loaded", steps: loaded } : { status: "unavailable" }),
      () => setUsage({ status: "failed" }),
    );
  };

  const { timing } = work;
  const busy = live && steps.some((step) => step.startedAt && !step.finishedAt);
  // An older server sends no finish times, so its newest step counts as the running one.
  const untimed = live && steps.length > 0 && !steps.at(-1)!.startedAt;
  const running = (step: WorkStep, index: number) =>
    live && (untimed ? index === steps.length - 1 : Boolean(step.startedAt) && !step.finishedAt);

  // Where the thinking stood when each step arrived, so each shows only the thinking before it.
  const [marks, setMarks] = useState<number[]>(() =>
    steps.map((_, index) => (busy && index === steps.length - 1 ? work.reasoning.length : 0)),
  );
  if (live && marks.length < steps.length)
    setMarks([...marks, ...steps.slice(marks.length).map(() => work.reasoning.length)]);
  const thoughtsBefore = (index: number) =>
    live ? reasoning.slice(marks[index - 1] ?? 0, marks[index]).trim() : "";

  const newest = steps.findLastIndex(running);
  const hidden =
    live && !all && steps.length > LIVE_STEP_WINDOW ? steps.length - LIVE_STEP_WINDOW : 0;
  // The step that just left the list closes up instead of vanishing; ones hidden from the start
  // never drew.
  const [hiddenAtFirst] = useState(hidden);
  const leaving = hidden > hiddenAtFirst ? 1 : 0;
  // A single call's clock is the one the header already shows.
  const headerStamp = !live && steps.length === 1 && timing ? toolActivityStamp(timing) : null;
  const headerClock = headerStamp ? stampClockText(headerStamp.at) : undefined;

  const openable = (step: WorkStep, index: number) =>
    !(details && running(step, index)) &&
    Boolean(
      (details ? stepCommand(step) : step.detail) || thoughtsBefore(index) || (loadUsage && !live),
    );
  const openableRows = steps.flatMap((step, index) => (openable(step, index) ? [index] : []));
  const allOpen = openableRows.length > 0 && openableRows.every((index) => shown.has(index));
  const toggle = (index: number) => {
    if (!shown.has(index)) requestUsage();
    setShown((previous) => {
      const next = new Set(previous);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  };

  return (
    <div className="pt-1 pb-1.5" data-testid="tool-rows">
      {!live && work.reasoning ? (
        <Reasoning text={work.reasoning} open={steps.length === 0} />
      ) : null}
      {hidden > 0 ? (
        <button
          type="button"
          data-testid="tool-rows-hidden"
          onClick={() => setAll(true)}
          data-motion={live ? "enter" : undefined}
          className="work-earlier ms-6 block rounded-md py-0.5 text-body-sm text-muted-foreground hover:text-foreground"
        >
          <Plural value={hidden} one="+# earlier step" other="+# earlier steps" />
        </button>
      ) : null}
      {!live && loadUsage && openableRows.length > 1 ? (
        <button
          type="button"
          onClick={() => {
            if (!allOpen) requestUsage();
            setShown(allOpen ? new Set() : new Set(openableRows));
          }}
          className="ms-6 rounded-md py-0.5 text-body-sm text-muted-foreground hover:text-foreground"
        >
          {allOpen ? <Trans>Collapse all</Trans> : <Trans>Expand all</Trans>}
        </button>
      ) : null}
      <ol>
        {steps.slice(hidden - leaving).map((step, offset) => {
          const index = hidden - leaving + offset;
          return (
            <StepRow
              // Steps are only ever added at the end.
              key={index}
              step={step}
              now={now}
              live={live}
              details={details}
              leaving={index < hidden}
              running={running(step, index)}
              thoughts={thoughtsBefore(index)}
              headerClock={headerClock}
              note={index === newest ? note : undefined}
              open={shown.has(index)}
              onToggle={openable(step, index) ? () => toggle(index) : undefined}
              usage={live ? undefined : usage}
            />
          );
        })}
        {live && !untimed && !work.writing && (steps.length > 0 || work.reasoning) ? (
          <Row
            kind="think"
            current
            live
            // Its place is kept while a tool runs, so the list does not shrink and grow each time.
            idle={busy}
            // Before the first step the header already says so.
            title={steps.length > 0 ? <Trans>Thinking…</Trans> : undefined}
            open={!busy && (details || steps.length === 0 || thinkingShown)}
            onToggle={
              !details && steps.length > 0 && thoughtsBefore(steps.length)
                ? () => setThinkingShown(!thinkingShown)
                : undefined
            }
          >
            <Thoughts text={thoughtsBefore(steps.length)} shimmer={thinking} />
          </Row>
        ) : null}
      </ol>
    </div>
  );
}

function StepRow({
  step,
  now,
  live,
  details,
  leaving,
  running,
  thoughts,
  note,
  headerClock,
  open: shown,
  onToggle,
  usage,
}: {
  step: WorkStep;
  now: number;
  live: boolean;
  details: boolean;
  leaving: boolean;
  running: boolean;
  thoughts: string;
  note?: string;
  headerClock?: string;
  open: boolean;
  onToggle?: () => void;
  usage?: UsageState;
}) {
  const { t } = useLingui();
  const duration = stepDurationMs(step, now);
  const elapsed = running && duration !== null ? Math.floor(duration / 1_000) * 1_000 : duration;
  const { detail } = step;
  const calls =
    usage?.status === "loaded"
      ? usage.steps[step.source.step]?.slice(step.source.from, step.source.from + step.count)
      : undefined;
  const showDetail = step.kind === "shell" || !calls?.some((call) => call?.arguments);
  const command = showDetail ? (details ? stepCommand(step) : detail) : undefined;
  const open = (details && running) || shown;
  const heading = shownHeading(step, details);
  const said = note ?? step.note;
  const stamp = step.count === 1 ? toolCallStamp(step, now) : null;
  return (
    <>
      {step.milestone && !leaving ? (
        <li
          data-testid="run-progress-milestone"
          dir="auto"
          className="work-row work-row-plain relative py-1 ps-6 text-body font-medium break-words text-foreground"
        >
          {step.milestone}
        </li>
      ) : null}
      {said && !leaving ? (
        <li
          data-testid="tool-step-note"
          className="work-row work-row-plain relative py-1 ps-6 text-body-sm text-foreground/75"
        >
          <ChatMarkdown>{said}</ChatMarkdown>
        </li>
      ) : null}
      <Row
        kind={step.kind}
        current={running}
        failed={Boolean(step.failed)}
        live={live}
        leaving={leaving}
        mono={details && !step.title && Boolean(detail)}
        title={
          <>
            {step.title || !stepCommand(step) || heading.length <= HEADING_MAX_CHARS
              ? heading
              : `${heading.slice(0, HEADING_MAX_CHARS)}…`}
            {step.count > 1 ? ` ×${step.count}` : ""}
          </>
        }
        time={elapsed === null || (live && elapsed < 1_000) ? null : formatCompactDuration(elapsed)}
        outcome={
          step.failed ? (
            step.failed.of === 1 ? (
              <Trans>Failed</Trans>
            ) : (
              <Trans>
                {step.failed.count} of {step.failed.of} failed
              </Trans>
            )
          ) : null
        }
        stamp={
          stamp && stampClockText(stamp) !== headerClock ? (
            <StampTime at={stamp} label={step.finishedAt ? t`Finished at` : t`Started at`} />
          ) : null
        }
        onToggle={onToggle}
        open={open}
      >
        {thoughts ? <Thoughts text={thoughts} /> : null}
        {command ? (
          <>
            {step.title && step.kind === "shell" && step.label !== "Shell" ? (
              <div className="pt-1.5 text-body-sm text-muted-foreground">{step.label}</div>
            ) : null}
            <pre
              data-testid="tool-step-command"
              dir="ltr"
              className="work-step-command mt-1.5 max-h-56 overflow-y-auto rounded-lg bg-[color-mix(in_oklab,var(--step)_10%,transparent)] px-3 py-2 font-mono text-body-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-(--step)"
            >
              {step.kind === "shell" ? <ShellCommandText command={command} /> : command}
            </pre>
          </>
        ) : null}
        {open && usage ? <UsageCalls step={step} calls={calls} status={usage.status} /> : null}
      </Row>
    </>
  );
}

const MAX_HIGHLIGHT_CHARS = 8_192;
const MAX_SHELL_CACHE = 200;
const shellTokenCache = new Map<string, ShellToken[]>();

function ShellCommandText({ command }: { command: string }) {
  const [highlight, setHighlight] = useState<{ command: string; tokens: ShellToken[] } | undefined>(
    () => {
      const cached = shellTokenCache.get(command);
      return cached ? { command, tokens: cached } : undefined;
    },
  );
  useEffect(() => {
    if (command.length > MAX_HIGHLIGHT_CHARS) return;
    const cached = shellTokenCache.get(command);
    if (cached) {
      setHighlight({ command, tokens: cached });
      return;
    }
    let current = true;
    void import("./shell-tokens")
      .then(({ tokenizeShell }) => tokenizeShell(command))
      .then((tokens) => {
        if (tokens) {
          if (shellTokenCache.size >= MAX_SHELL_CACHE) {
            const oldest = shellTokenCache.keys().next().value;
            if (oldest !== undefined) shellTokenCache.delete(oldest);
          }
          shellTokenCache.set(command, tokens);
        }
        if (current && tokens) setHighlight({ command, tokens });
      })
      .catch(() => {
        if (current) setHighlight(undefined);
      });
    return () => {
      current = false;
    };
  }, [command]);

  if (highlight?.command !== command) return command;
  let offset = 0;
  return highlight.tokens.map(({ kind, text }) => {
    const start = offset;
    offset += text.length;
    return kind === "plain" ? (
      text
    ) : (
      <span key={start} data-shell-token={kind}>
        {text}
      </span>
    );
  });
}

/** What each call of a finished step was given and returned. */
function UsageCalls({
  step,
  calls,
  status,
}: {
  step: WorkStep;
  calls?: readonly (ToolUsageCall | null)[];
  status: UsageState["status"];
}) {
  const { t } = useLingui();
  return (
    <ol className="mt-1.5 space-y-1.5 text-body-sm text-muted-foreground">
      {calls?.map((call, index) =>
        call ? (
          // Calls only ever come in the order they were made.
          <li key={index} data-testid="tool-usage-call" className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2">
              {step.count > 1 ? <Trans>Call {index + 1}</Trans> : null}
              {call.outcome === "succeeded" ? <Trans>Succeeded</Trans> : null}
              {call.outcome === "failed" ? <Trans>Failed</Trans> : null}
            </div>
            {call.arguments ? <UsageText label={t`Arguments`} text={call.arguments} /> : null}
            {call.result ? <UsageText label={t`Result`} text={call.result} /> : null}
          </li>
        ) : null,
      )}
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

function formatUsageText(text: string): string {
  if (!/^\s*[[{]/.test(text)) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function UsageText({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-1">
      <div>{label}</div>
      <pre
        dir="auto"
        className="max-h-40 overflow-auto rounded-lg bg-muted px-3 py-2 font-mono text-body-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-foreground/85"
      >
        {formatUsageText(text)}
      </pre>
    </div>
  );
}

/** A dot on the rail with its line, and what opens below it. */
function Row({
  kind,
  current = false,
  live = false,
  idle = false,
  leaving = false,
  failed = false,
  mono = false,
  title,
  time,
  stamp,
  outcome,
  onToggle,
  open = true,
  children,
}: {
  kind: ToolKind | "think";
  current?: boolean;
  /** Grows into the list as it arrives. */
  live?: boolean;
  /** Keeps its place without being seen. */
  idle?: boolean;
  /** Closes up as it leaves the list. */
  leaving?: boolean;
  failed?: boolean;
  mono?: boolean;
  title?: ReactNode;
  time?: string | null;
  stamp?: ReactNode;
  outcome?: ReactNode;
  onToggle?: () => void;
  open?: boolean;
  children?: ReactNode;
}) {
  // Drawn from the first time it opens, so folded code and thinking cost nothing while they stream.
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const line = (
    <>
      <span
        dir="auto"
        className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${mono ? "font-mono text-body-sm" : ""}`}
      >
        {title}
      </span>
      {outcome ? <span className="shrink-0 text-body-sm text-(--step)">{outcome}</span> : null}
      {time ? (
        <span className="shrink-0 text-body-sm text-muted-foreground tabular-nums">{time}</span>
      ) : null}
      {stamp ? <span className="shrink-0 text-body-sm">{stamp}</span> : null}
    </>
  );
  const lineClass = `flex w-full min-w-0 items-baseline gap-3 rounded-md text-start text-body ${
    current ? "text-foreground" : "text-muted-foreground"
  }`;
  return (
    <li
      data-work-row
      data-step-kind={kind}
      data-step-failed={failed || undefined}
      data-motion={leaving ? "leave" : live ? "enter" : undefined}
      data-idle={idle || undefined}
      aria-hidden={idle || leaving || undefined}
      inert={idle || leaving}
      className="work-row relative py-1 ps-6"
    >
      <span
        aria-hidden
        data-work-dot={failed ? "failed" : kind}
        data-current={(current && !idle) || undefined}
        className="work-dot absolute start-1 top-2.5 size-2 rounded-full bg-(--step)"
      />
      {onToggle ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={`${lineClass} outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring`}
        >
          {line}
        </button>
      ) : title ? (
        <div className={lineClass}>{line}</div>
      ) : null}
      <div
        inert={!open}
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden">{opened ? children : null}</div>
      </div>
    </li>
  );
}

/** The thinking behind the current step, following its newest line unless the reader scrolled up. */
function Thoughts({ text, shimmer = false }: { text: string; shimmer?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  useLayoutEffect(() => {
    if (box.current && text && pinnedRef.current) {
      box.current.scrollTop = box.current.scrollHeight;
    }
  }, [text]);
  if (!text) return null;
  return (
    <div data-chat-part="reasoning" className="pt-1">
      <div
        ref={box}
        dir="auto"
        data-chat-part-body
        data-reasoning-shimmer={shimmer || undefined}
        onScroll={(event) => {
          const el = event.currentTarget;
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="max-h-60 overflow-y-auto border-s-2 border-border ps-3 text-body-sm leading-relaxed text-muted-foreground data-[reasoning-shimmer]:[&_.rk-chat-markdown>:last-child]:text-shimmer"
      >
        <ChatReasoningMarkdown>{text}</ChatReasoningMarkdown>
      </div>
    </div>
  );
}

/** All the thinking behind a finished reply. */
function Reasoning({ text, open: startsOpen }: { text: string; open: boolean }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(startsOpen);
  const [copied, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  return (
    <div
      className={`relative pb-1 ps-6 ${startsOpen ? "" : "work-row"}`}
      data-chat-part="reasoning"
      data-step-kind="think"
    >
      {startsOpen ? null : (
        <button
          type="button"
          data-chat-part-toggle
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="rounded-md py-0.5 text-body text-muted-foreground hover:text-foreground"
        >
          <span aria-hidden className="absolute start-1 top-2 size-2 rounded-full bg-(--step)" />
          <Trans>Reasoning</Trans>
        </button>
      )}
      {open ? (
        <>
          <div
            dir="auto"
            data-chat-part-body
            className="max-h-[50vh] overflow-y-auto border-s-2 border-border ps-3 pe-8 text-body-sm leading-relaxed text-muted-foreground"
          >
            <ChatReasoningMarkdown>{text}</ChatReasoningMarkdown>
          </div>
          <button
            type="button"
            data-testid="reasoning-copy-button"
            aria-label={copied ? t`Copied` : t`Copy reasoning`}
            onClick={() => void copy(text)}
            className="absolute end-0 top-0 grid size-7 place-items-center rounded-md text-muted-foreground hover:text-foreground"
          >
            {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
          </button>
          <span role="status" className="sr-only">
            {copied ? t`Copied` : null}
          </span>
        </>
      ) : null}
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy reasoning`}
      />
    </div>
  );
}
