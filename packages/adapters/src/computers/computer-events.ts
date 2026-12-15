import {
  SandboxAllowanceUsedError,
  SandboxEgressNotEnforcedError,
  SandboxUnavailableError,
  SandboxUnresponsiveError,
  WorkspaceTooLargeError,
} from "@rakazo/adapter-kit";
import type {
  COMPUTER_EVENT_ACTIONS,
  COMPUTER_EVENT_KINDS,
  COMPUTER_FAILURE_REASONS,
  ComputerUpdate,
} from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

export type NewComputerEvent = {
  computerId: string;
  spaceId: string;
  botId?: string | null;
  operationId: string;
  kind: (typeof COMPUTER_EVENT_KINDS)[number];
  action?: (typeof COMPUTER_EVENT_ACTIONS)[number];
  stage?: ComputerUpdate["stage"];
  reason?: string;
  at?: Date;
};

type ComputerFailureReason = (typeof COMPUTER_FAILURE_REASONS)[number];

/**
 * Records one thing that happened to a computer. Recording the same operation, kind and stage
 * again keeps the first row, and a failure to record never reaches the work being logged.
 */
export async function recordComputerEvent(
  db: Pick<Prisma.TransactionClient, "computerEvent">,
  event: NewComputerEvent,
): Promise<void> {
  const { stage, ...row } = event;
  await bestEffort(
    "record computer event",
    (async () =>
      db.computerEvent.createMany({
        // The empty stage stands for "no stage" so the unique key still dedupes.
        data: [{ ...row, stage: stage ?? "" }],
        skipDuplicates: true,
      }))(),
  );
}

/** The fixed reason an error is shown as; the error's own text is never carried over. */
export function failureReason(error: unknown): ComputerFailureReason {
  if (error instanceof SandboxEgressNotEnforcedError) return "host_firewall";
  if (error instanceof SandboxAllowanceUsedError) return "allowance_used";
  if (error instanceof WorkspaceTooLargeError) return "workspace_too_large";
  if (error instanceof SandboxUnavailableError) return "provider_unavailable";
  if (error instanceof SandboxUnresponsiveError) return "provider_unresponsive";
  return "unknown";
}

/** Deletes events older than the cutoff and returns how many went. */
export async function pruneComputerEvents(prisma: PrismaClient, olderThan: Date): Promise<number> {
  const { count } = await prisma.computerEvent.deleteMany({ where: { at: { lt: olderThan } } });
  return count;
}
