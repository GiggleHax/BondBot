import * as z from "zod";
import { Id, IsoDate } from "../ids.js";
import { COMPUTER_UPDATE_STAGES, ComputerModeSchema } from "./computer.js";

export const COMPUTER_EVENT_KINDS = [
  "started",
  "stage_entered",
  "completed",
  "failed",
  "stopped",
] as const;

export const COMPUTER_EVENT_ACTIONS = ["update", "recover", "boot"] as const;

export const COMPUTER_FAILURE_REASONS = [
  "host_firewall",
  "provider_unavailable",
  "provider_unresponsive",
  "allowance_used",
  "workspace_too_large",
  "interrupted",
  "unknown",
] as const;

/** `host_restarted` is no longer written but stays valid for rows logged before. */
export const COMPUTER_STOP_REASONS = [
  "container_missing",
  "unresponsive",
  "restarted",
  "host_restarted",
  "allowance_used",
  "active_limit",
  "unknown",
] as const;

/** One thing that happened to a computer during an update, recovery, boot or unexpected stop. */
const ComputerEventSchema = z.object({
  id: Id,
  computerId: Id,
  botId: Id.nullable(),
  name: z.string(),
  mode: ComputerModeSchema,
  /** Groups the events of one run; a stop carries its own. */
  operationId: z.string(),
  kind: z.enum(COMPUTER_EVENT_KINDS),
  action: z.enum(COMPUTER_EVENT_ACTIONS).nullable(),
  stage: z.enum(COMPUTER_UPDATE_STAGES).nullable(),
  reason: z.string().nullable(),
  at: IsoDate,
});

/** Accepts either a legacy ISO timestamp or a composite `<iso>|<id>` keyset cursor. */
export const ComputerLogCursorSchema = z.string().refine((value) => {
  const [iso] = value.split("|");
  return Boolean(iso && IsoDate.safeParse(iso).success);
}, "Invalid computer log cursor");

/** Newest first. `nextCursor` is `<at>|<id>` of the last event, or null when there is no more. */
export const ComputerLogSchema = z.object({
  events: z.array(ComputerEventSchema),
  nextCursor: ComputerLogCursorSchema.nullable(),
  last24h: z.object({ restarts: z.number().int(), failures: z.number().int() }),
});

export type ComputerEvent = z.infer<typeof ComputerEventSchema>;
