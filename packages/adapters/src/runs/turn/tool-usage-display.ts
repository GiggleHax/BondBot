import type { AgentToolCompletion } from "@rakazo/adapter-kit";
import type { MessageBlock, ToolUsageCall, ToolUsageHistory } from "@rakazo/contracts";
import { redactSecrets } from "@rakazo/core";
import { READ_MEETING_TRANSCRIPT } from "../../meetings/meeting-chat.tool-definition.js";
import { READ_TOOL_RESULT } from "../../runtime/context/tool-result-recovery.tool-definition.js";
import type { ReplyState } from "../assembly/run-context.js";
import { toolCompletionOutcome } from "./tool-completion-audit.js";
import { bounded, keptToolArguments, keptToolResult } from "./tool-step-calls.js";

const DISPLAY_TEXT_MAX = 4_000;
// Wider than the audit's isSecretTool on purpose: the reply shows arguments to everyone in the
// chat, so secret_request stays out of it too.
const SECRET_TOOL = /secret/i;
// Withhold the payload instead of guessing where a credential header value ends. Check plain
// headers, object fields and header pairs before the display bound can separate name from value.
const CREDENTIAL_HEADER =
  /\b(?:(?:set[-_ ]?)?cookies?|(?:proxy[-_ ]?)?authorization|x[-_]api[-_]key)(?:["'\\]+\s*[,:]|\s*[:=])/i;

const containsCredentialHeader = (text: string) => CREDENTIAL_HEADER.test(text);

export function displayToolCallArguments(
  name: string,
  args: unknown,
  secrets: string[],
): ToolUsageCall | undefined {
  if (SECRET_TOOL.test(name) || name === READ_MEETING_TRANSCRIPT || name === READ_TOOL_RESULT)
    return;
  const text = keptToolArguments(args, secrets);
  return text === undefined || containsCredentialHeader(text)
    ? {}
    : { arguments: bounded(text, DISPLAY_TEXT_MAX, secrets) };
}

export function keepDisplayToolResult(
  reply: Pick<ReplyState, "toolUsage">,
  completion: AgentToolCompletion,
  secrets: string[],
) {
  const call = reply.toolUsage?.get(completion.executionId);
  if (!call || completion.paused) return;
  const result = keptToolResult(completion, secrets, DISPLAY_TEXT_MAX, containsCredentialHeader);
  const outcome = toolCompletionOutcome(completion);
  reply.toolUsage?.set(completion.executionId, {
    ...call,
    ...(result === undefined ? {} : { result }),
    ...(outcome === undefined ? {} : { outcome }),
  });
}

export function toolUsageForReply(
  blocks: readonly MessageBlock[],
  calls: readonly Pick<ReplyState["toolCalls"][number], "label" | "executionId">[],
  captured: ReadonlyMap<string, ToolUsageCall> | undefined,
  secrets: string[],
): ToolUsageHistory | undefined {
  if (!captured?.size) return undefined;
  const groups: ToolUsageHistory["groups"] = [];
  let index = 0;
  let any = false;
  for (const block of blocks) {
    if (block.kind !== "steps") continue;
    const group: ToolUsageHistory["groups"][number] = [];
    for (const step of block.steps) {
      const span = calls.slice(index, index + step.count);
      if (span.length !== step.count || span.some((call) => call.label !== step.label))
        return undefined;
      index += step.count;
      group.push(
        span.map(({ executionId }) => {
          const call = captured.get(executionId);
          if (!call) return null;
          any = true;
          return {
            ...call,
            ...(call.arguments === undefined
              ? {}
              : { arguments: redactSecrets(call.arguments, secrets) }),
            ...(call.result === undefined ? {} : { result: redactSecrets(call.result, secrets) }),
          };
        }),
      );
    }
    groups.push(group);
  }
  return any && index === calls.length ? { groups } : undefined;
}
