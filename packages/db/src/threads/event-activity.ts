import { hasThinkingActivityMarker, ThreadActivityPayloadSchema } from "@rakazo/contracts";
import { RunHistoryWriteError } from "./messages.js";

function payloadRecord(payload: unknown): Record<string, unknown> | null {
  return payload !== null && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
}

/** Thinking markers come only from the run's current lease holder. */
export function isActivityEvent(input: {
  type: string;
  payload: unknown;
  runId?: string | null;
  lease?: unknown;
}): boolean {
  const payload = payloadRecord(input.payload);
  if (input.type !== "thread.meta" || !payload || !hasThinkingActivityMarker(payload)) return false;
  ThreadActivityPayloadSchema.parse(payload);
  if (!input.runId || !input.lease) throw new RunHistoryWriteError();
  return true;
}
