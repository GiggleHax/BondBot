import { createHash } from "node:crypto";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import {
  BackupGroupSchema,
  COMPUTER_DISK_BYTES_PER_GIB,
  COMPUTER_DISK_DEFAULT_GB,
  COMPUTER_DISK_WARNING_PERCENT,
} from "@rakazo/contracts";
import { deadlineSignal } from "@rakazo/core";
import type { Computer, Prisma, PrismaClient } from "@rakazo/db";
import { readJsonColumn } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { z } from "zod";
import { DISK_NOTE_INSTRUCTION } from "./computer-disk.prompt.js";
import { sandboxKindCapabilities } from "./sandbox/sandbox-kind-capabilities.js";

const MEASURE_TIMEOUT_MS = 5_000;
const DU_TIMEOUT_MS = 15_000;
/** How full the disk is before the bot is told at the start of a run. */
export const DISK_NOTE_PERCENT = 85;
/** How full the disk is before the user sees a warning on the computer. */
export const DISK_WARNING_PERCENT = COMPUTER_DISK_WARNING_PERCENT;
const DEFAULT_DISK_LIMIT_BYTES =
  BigInt(COMPUTER_DISK_DEFAULT_GB) * BigInt(COMPUTER_DISK_BYTES_PER_GIB);

export interface ComputerDisk {
  diskUsedBytes: bigint;
  diskFreeBytes: bigint;
  homeUsedBytes?: bigint | null;
}
type StoredDisk = {
  diskUsedBytes?: bigint | null;
  diskFreeBytes?: bigint | null;
  homeUsedBytes?: bigint | null;
  diskLimitBytes?: bigint | null;
};

async function runDiskCommand(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  argv: string[],
  context: AdapterContext,
  { timeoutMs = MEASURE_TIMEOUT_MS, allowNonZeroWithStdout = false } = {},
): Promise<string | undefined> {
  let stdout = "";
  let exitCode: number | undefined;
  try {
    for await (const event of sandbox.execute(
      computer,
      { argv, cwd: ".", timeoutMs },
      {
        ...context,
        signal: deadlineSignal(timeoutMs, context.signal),
      },
    )) {
      if (event.type === "stdout") stdout += event.data;
      if (event.type === "exit") exitCode = event.code;
    }
  } catch {
    return undefined;
  }
  return exitCode === 0 || (allowNonZeroWithStdout && stdout.trim().length > 0)
    ? stdout
    : undefined;
}

/**
 * The use of whichever is fuller, the home filesystem or the provider's own storage cap, along
 * with the workspace folder size. Undefined where the computer is the user's own or cannot say.
 */
export async function measureComputerDisk(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<ComputerDisk | undefined> {
  const capabilities = sandboxKindCapabilities(computer.kind);
  if (capabilities.nativeShell || capabilities.unavailable) return undefined;
  const [home, capped] = await Promise.all([
    measureHomeFilesystem(sandbox, computer, context),
    measureStorageCap(sandbox, computer, context),
  ]);
  if (!home || !capped) return home ?? capped;
  if (diskUsedPercent(capped)! > (diskUsedPercent(home) ?? 0)) {
    return home.homeUsedBytes !== undefined
      ? { ...capped, homeUsedBytes: home.homeUsedBytes }
      : capped;
  }
  return home;
}

async function measureStorageCap(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<ComputerDisk | undefined> {
  try {
    const capped = await sandbox.storageCap?.(computer, {
      ...context,
      signal: deadlineSignal(MEASURE_TIMEOUT_MS, context.signal),
    });
    if (!capped) return undefined;
    const { usedBytes, limitBytes } = capped;
    return {
      diskUsedBytes: usedBytes,
      diskFreeBytes: limitBytes > usedBytes ? limitBytes - usedBytes : 0n,
    };
  } catch {
    return undefined;
  }
}

async function measureHomeFilesystem(
  sandbox: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
): Promise<ComputerDisk | undefined> {
  const dfOut = await runDiskCommand(sandbox, computer, ["df", "-Pk", "."], context);
  const parsed = dfOut !== undefined ? parseDf(dfOut) : undefined;
  if (!parsed) return undefined;
  // GNU `du` exits 1 if a single entry is unreadable while still printing the workspace total.
  const duOut = await runDiskCommand(sandbox, computer, ["du", "-sk", "."], context, {
    timeoutMs: DU_TIMEOUT_MS,
    allowNonZeroWithStdout: true,
  });
  const homeUsedBytes = duOut !== undefined ? parseDu(duOut) : undefined;
  return homeUsedBytes !== undefined ? { ...parsed, homeUsedBytes } : parsed;
}

/** `df -Pk` prints a header and one line whose third and fourth fields are used and free KiB. */
export function parseDf(output: string): ComputerDisk | undefined {
  const fields = output.trim().split("\n").at(-1)?.trim().split(/\s+/) ?? [];
  const [used, free] = [fields.at(-4), fields.at(-3)];
  if (fields.length < 6 || !/^\d+$/.test(used ?? "") || !/^\d+$/.test(free ?? "")) return undefined;
  return { diskUsedBytes: BigInt(used!) * 1024n, diskFreeBytes: BigInt(free!) * 1024n };
}

/** `du -sk .` prints `<KiB>\t.` (total workspace KiB). */
export function parseDu(output: string): bigint | undefined {
  const match = output
    .trim()
    .split("\n")
    .at(-1)
    ?.trim()
    .match(/^(\d+)\s+\.$/);
  if (!match) return undefined;
  return BigInt(match[1]!) * 1024n;
}

export function effectiveDiskLimitBytes(disk: Pick<StoredDisk, "diskLimitBytes">): bigint {
  return disk.diskLimitBytes && disk.diskLimitBytes > 0n
    ? disk.diskLimitBytes
    : DEFAULT_DISK_LIMIT_BYTES;
}

/** Percent of this computer's own storage allowance used, rounded up; null if home size unmeasured. */
export function homeUsedPercent(
  disk: Pick<StoredDisk, "homeUsedBytes" | "diskLimitBytes">,
): number | null {
  if (disk.homeUsedBytes == null) return null;
  if (disk.homeUsedBytes <= 0n) return 0;
  const limit = effectiveDiskLimitBytes(disk);
  return Number((disk.homeUsedBytes * 100n + limit - 1n) / limit);
}

/** A measurement to store; once both workspace and host have room again, a hidden warning can return. */
export function diskUpdate(disk: ComputerDisk, diskLimitBytes?: bigint | null) {
  const botPercent = homeUsedPercent({ ...disk, diskLimitBytes });
  const hostPercent = diskUsedPercent(disk);
  const highest =
    botPercent !== null || hostPercent !== null
      ? Math.max(botPercent ?? 0, hostPercent ?? 0)
      : null;
  return highest !== null && highest < DISK_WARNING_PERCENT
    ? { ...disk, diskDismissedPercent: null }
    : disk;
}

/** Measures in the background, so neither a slow command nor a failure holds anything up. */
export function recordComputerDisk(
  deps: { prisma: PrismaClient; sandbox: SandboxProvider },
  computerId: string,
  computer: ComputerRef,
  context: AdapterContext,
  diskLimitBytes?: bigint | null,
): void {
  void measureComputerDisk(deps.sandbox, computer, context)
    .then(async (disk) => {
      if (!disk) return;
      // Only while the same machine still runs: a late result must not touch a sleep claim or
      // describe a replacement.
      await deps.prisma.computer.updateMany({
        where: { id: computerId, state: "running", providerRef: computer.providerRef },
        data: diskUpdate(disk, diskLimitBytes),
      });
    })
    .catch((error: unknown) => getLogger().warn("computer.disk_record_failed", { error }));
}

/** Percent full as df reports it (host/filesystem), rounded up; null when never measured. */
export function diskUsedPercent(
  disk: Pick<StoredDisk, "diskUsedBytes" | "diskFreeBytes">,
): number | null {
  const { diskUsedBytes: used, diskFreeBytes: free } = disk;
  if (used == null || free == null || used + free === 0n) return null;
  if (used <= 0n) return 0;
  return Number((used * 100n + used + free - 1n) / (used + free));
}

/** Prefer the computer's own workspace usage percent when measured; fall back to filesystem df. */
function effectiveDiskUsedPercent(disk: StoredDisk): number | null {
  return homeUsedPercent(disk) ?? diskUsedPercent(disk);
}

export function diskNoteInstruction(disk: StoredDisk): string | undefined {
  const percent = effectiveDiskUsedPercent(disk);
  if (percent === null || percent < DISK_NOTE_PERCENT) return undefined;
  return DISK_NOTE_INSTRUCTION;
}

const saveLimitSchema = z.object({
  limit: z.enum(["files", "bytes"]),
  selected: z
    .object({
      bytes: z.number().int().nonnegative(),
      files: z.number().int().nonnegative(),
      groups: z.array(BackupGroupSchema).max(4).optional(),
    })
    .optional(),
  maxBytes: z.number(),
  maxFiles: z.number(),
  generation: z.number(),
  disk: z.string().optional(),
  revision: z.string(),
  savedAt: z.number().nullable(),
  diskUsedBytes: z.number().nullable(),
  attemptedAt: z.number(),
  retryAt: z.number(),
});

export function saveLimitDisk(kind: string, providerRef: string) {
  return createHash("sha256")
    .update(JSON.stringify([kind, providerRef]))
    .digest("hex");
}

/** An older refusal no longer describes a replacement or a later save of identical content. */
export function currentSaveLimit(computer: {
  id?: string;
  homeSaveLimit?: unknown;
  kind?: string;
  providerRef?: string | null;
  state?: string;
  homeRevision: string;
  homeRevisionAt?: Date | null;
  screenGeneration?: number;
}) {
  if (!computer.id || !computer.homeSaveLimit) return;
  const last = readJsonColumn(
    saveLimitSchema.nullable(),
    computer.homeSaveLimit,
    { table: "computers", column: "homeSaveLimit", id: computer.id },
    { fallback: null },
  );
  if (
    last &&
    // A normal sleep revokes screen links once without replacing the disk.
    (last.generation === computer.screenGeneration ||
      (computer.state === "suspended" &&
        last.generation + 1 === computer.screenGeneration &&
        computer.kind &&
        computer.providerRef &&
        last.disk === saveLimitDisk(computer.kind, computer.providerRef))) &&
    last.revision === computer.homeRevision &&
    last.savedAt === (computer.homeRevisionAt?.getTime() ?? null)
  )
    return last;
}

/** Booting revokes screen links even when the same disk resumes unchanged. */
export async function retainSaveLimitOnResume(tx: Prisma.TransactionClient, computer: Computer) {
  if (!computer.homeSaveLimit || !computer.providerRef) return;
  const last = currentSaveLimit(computer);
  if (!last || last.disk !== saveLimitDisk(computer.kind, computer.providerRef)) return;
  const generation = computer.screenGeneration + 1;
  await tx.computer.updateMany({
    where: {
      id: computer.id,
      screenGeneration: generation,
      homeRevision: computer.homeRevision,
      homeRevisionAt: computer.homeRevisionAt,
      homeSaveLimit: { equals: computer.homeSaveLimit },
    },
    data: { homeSaveLimit: { ...last, generation } },
  });
}
