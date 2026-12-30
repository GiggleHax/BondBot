import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { StepCallTimes } from "@rakazo/contracts";
import { humanizeToolName } from "@rakazo/core";
import { redactKeptToolText } from "../../integrations/connector-safety.js";
import { clipToolResultText } from "../../runtime/pi/pi-runtime-limits.js";
import { describeToolActivity } from "../../runtime/pi/tools/tool-activity.js";
import type { RuntimeEvent } from "./run-turn.js";

const STEP_TITLE_LIMIT = 200;
/** Long enough for a whole script; it is saved with the reply, so it stays bounded. */
const STEP_DETAIL_LIMIT = 1_000;

const HIDDEN = "[redacted]";
/** A value written out in the command. `$NAME` and `$(…)` only point at one, so they stay. */
const VALUE = String.raw`(?:"(?!\$)[^"]*"|'[^']*'|(?!["'$])[^\s"';|&]+)`;
const COMMAND_SECRETS: readonly (readonly [RegExp, string])[] = [
  // https://user:password@host
  [/(:\/\/[^\s/:@]*:)(?!\$)[^\s/@]+(?=@)/g, `$1${HIDDEN}`],
  // GH_TOKEN=…, DB_PASS=…, --password …, --api-key=…
  [
    new RegExp(
      String.raw`(\b[\w.-]*(?:token|passw(?:or)?d|passphrase|pass|secret|api[_-]?key|private[_-]?key|access[_-]?key)(?:=|\s*:\s+))${VALUE}`,
      "gi",
    ),
    `$1${HIDDEN}`,
  ],
  [
    new RegExp(
      String.raw`(\s--?(?:[\w-]*-)?(?:token|passw(?:or)?d|passphrase|pass|secret|api-?key)\s+)(?!-)${VALUE}`,
      "gi",
    ),
    `$1${HIDDEN}`,
  ],
  [new RegExp(String.raw`(\bsshpass\s+-p\s*)${VALUE}`, "g"), `$1${HIDDEN}`],
  // curl -u name:password
  [/(\bcurl\b[^|;&\n]*?\s(?:-u|--user)\s+["']?[^\s:"']+:)(?!\$)[^\s"']+/g, `$1${HIDDEN}`],
  [/\b(?:gh[pousr]_|github_pat_|glpat-|hf_|xox[abposr]-|[rs]k_live_)[A-Za-z0-9_-]{10,}/g, HIDDEN],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, HIDDEN],
  [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    HIDDEN,
  ],
];

/** The command as it can be shown to everyone in the chat. */
export function shownCommand(command: string, secrets: readonly string[]): string {
  const hidden = COMMAND_SECRETS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    redactKeptToolText(command, secrets),
  );
  return clipToolResultText(hidden.trim(), STEP_DETAIL_LIMIT);
}

/** What a call's timeline step says: a title in plain words, and the whole command it runs. */
export function toolStepDisplay(
  event: RuntimeEvent<"tool">,
  findTool: (name: string) => ConnectorTool | undefined,
  secrets: readonly string[],
): Pick<StepCallTimes, "title" | "detail"> {
  if (event.name === "shell" || event.name === "user_computer_shell") {
    const title = clipToolResultText(
      redactKeptToolText(event.title ?? "", secrets)
        .replace(/\s+/g, " ")
        .trim(),
      STEP_TITLE_LIMIT,
    );
    const detail = shownCommand(String(event.args.command ?? event.args.cmd ?? ""), secrets);
    return { ...(title ? { title } : {}), ...(detail ? { detail } : {}) };
  }
  const title = redactKeptToolText(
    describeToolActivity(event.name, event.args, findTool, STEP_TITLE_LIMIT),
    secrets,
  );
  // Nothing better than the tool's name is known, and the step's label already says that.
  return title === `Using ${humanizeToolName(event.name).toLowerCase()}` ? {} : { title };
}
