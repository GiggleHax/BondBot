import {
  DISK_WARNING_PERCENT,
  diskUsedPercent,
  effectiveDiskLimitBytes,
  homeUsedPercent,
  readHostDriveStats,
  sandboxKindCapabilities,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import {
  COMPUTER_DISK_BYTES_PER_GIB,
  COMPUTER_DISK_DEFAULT_GB,
  COMPUTER_DISK_MAX_GB,
  COMPUTER_DISK_MIN_GB,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import {
  assertNotAnotherPersonsControl,
  computerStatus,
  getComputerBot,
} from "../../computers/computer-control.js";
import type { RouterContext } from "../context.js";

function updatesVisibleTo(actor: Actor): Prisma.ComputerWhereInput {
  return {
    OR: [
      { bots: { some: { archivedAt: null } } },
      { scope: "member", userId: actor.userId, memberBot: { archivedAt: null } },
    ],
  };
}

export function computerStorageRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  return {
    dismissDiskWarning: authed.computer.dismissDiskWarning.handler(async ({ context, input }) => {
      const computer = (await getComputerBot(deps, context.actor, input.botId)).computer;
      if (computer) {
        const botPercent = homeUsedPercent(computer);
        const hostPercent = diskUsedPercent(computer);
        const percent =
          botPercent !== null || hostPercent !== null
            ? Math.max(botPercent ?? 0, hostPercent ?? 0)
            : null;
        if (percent !== null) {
          await deps.prisma.computer.updateMany({
            where: { id: computer.id },
            data: { diskDismissedPercent: percent },
          });
          await deps.events.publishRosterChange?.({ spaceIds: [context.actor.spaceId] });
        }
      }
      return { ok: true as const };
    }),
    storageOverview: authed.computer.storageOverview.handler(async ({ context }) => {
      const [drive, computers, existingTeam] = await Promise.all([
        readHostDriveStats(deps.home, deps.dataDir),
        deps.prisma.computer.findMany({
          where: { spaceId: context.actor.spaceId, ...updatesVisibleTo(context.actor) },
          select: {
            scope: true,
            userId: true,
            diskLimitBytes: true,
            homeUsedBytes: true,
            diskUsedBytes: true,
            diskFreeBytes: true,
          },
        }),
        deps.prisma.computer.findFirst({
          where: { spaceId: context.actor.spaceId, scope: "team" },
          select: { diskLimitBytes: true, homeUsedBytes: true },
        }),
      ]);
      let allocatedBytes = 0;
      let botsUsedBytes = 0;
      let teamComputerLimitBytes: number | null = null;
      let teamComputerUsedBytes: number | null = null;
      let fallbackTotal: number | null = null;
      let fallbackFree: number | null = null;
      for (const item of computers) {
        const limit = Number(effectiveDiskLimitBytes(item));
        const used = item.homeUsedBytes != null ? Number(item.homeUsedBytes) : 0;
        allocatedBytes += limit;
        botsUsedBytes += used;
        if (item.scope === "team" && teamComputerLimitBytes === null) {
          teamComputerLimitBytes = limit;
          teamComputerUsedBytes = item.homeUsedBytes != null ? used : null;
        }
        if (
          fallbackTotal === null &&
          item.diskUsedBytes != null &&
          item.diskFreeBytes != null &&
          item.diskUsedBytes + item.diskFreeBytes > 0n
        ) {
          fallbackTotal = Number(item.diskUsedBytes + item.diskFreeBytes);
          fallbackFree = Number(item.diskFreeBytes);
        }
      }
      if (teamComputerLimitBytes === null && existingTeam) {
        teamComputerLimitBytes = Number(effectiveDiskLimitBytes(existingTeam));
        teamComputerUsedBytes =
          existingTeam.homeUsedBytes != null ? Number(existingTeam.homeUsedBytes) : null;
      }
      const driveTotalBytes = drive?.totalBytes ?? fallbackTotal;
      const driveFreeBytes = drive?.freeBytes ?? fallbackFree;
      const driveUsedBytes =
        drive?.usedBytes ??
        (driveTotalBytes !== null && driveFreeBytes !== null
          ? Math.max(0, driveTotalBytes - driveFreeBytes)
          : null);
      return {
        driveTotalBytes,
        driveFreeBytes,
        driveUsedBytes,
        allocatedBytes,
        botsUsedBytes,
        computerCount: computers.length,
        teamComputerLimitBytes,
        teamComputerUsedBytes,
        defaultGb: COMPUTER_DISK_DEFAULT_GB,
        minGb: COMPUTER_DISK_MIN_GB,
        maxGb: COMPUTER_DISK_MAX_GB,
      };
    }),
    setDiskLimit: authed.computer.setDiskLimit.handler(async ({ context, input }) => {
      const bot = await getComputerBot(deps, context.actor, input.botId);
      if (!bot.computer) throw new IsolationError();
      const capabilities = sandboxKindCapabilities(bot.computer.kind);
      if (capabilities.unavailable || capabilities.runsOnUserMachine) {
        throw new ClientError("BAD_REQUEST", "Storage limits cannot be adjusted for this computer");
      }
      assertNotAnotherPersonsControl(bot.computer, context.actor);
      const newLimitBytes = BigInt(input.limitGb) * BigInt(COMPUTER_DISK_BYTES_PER_GIB);
      const currentLimitBytes = effectiveDiskLimitBytes(bot.computer);
      const currentUsedBytes = bot.computer.homeUsedBytes ?? 0n;
      if (newLimitBytes < currentLimitBytes && currentUsedBytes > newLimitBytes) {
        throw new ClientError(
          "BAD_REQUEST",
          "Storage limit cannot be smaller than the space already used by this computer",
        );
      }
      if (newLimitBytes > currentLimitBytes) {
        const drive = await readHostDriveStats(deps.home, deps.dataDir);
        // Check full headroom above actual disk usage so repeated small increases cannot bypass free space.
        const neededBytes = Number(
          newLimitBytes > currentUsedBytes ? newLimitBytes - currentUsedBytes : 0n,
        );
        if (drive && neededBytes > drive.freeBytes) {
          throw new ClientError(
            "BAD_REQUEST",
            "Not enough free space on this computer's drive for that storage limit",
          );
        }
      }
      const newPercent = homeUsedPercent({
        homeUsedBytes: bot.computer.homeUsedBytes,
        diskLimitBytes: newLimitBytes,
      });
      const hostPercent = diskUsedPercent(bot.computer);
      const highestPercent =
        newPercent !== null || hostPercent !== null
          ? Math.max(newPercent ?? 0, hostPercent ?? 0)
          : null;
      await deps.prisma.computer.update({
        where: { id: bot.computer.id },
        data: {
          diskLimitBytes: newLimitBytes,
          ...(highestPercent === null || highestPercent < DISK_WARNING_PERCENT
            ? { diskDismissedPercent: null }
            : {}),
        },
      });
      await Promise.all([
        deps.events.publishSpaceChange?.(context.actor.spaceId, "computerUpdates"),
        deps.events.publishRosterChange?.({ spaceIds: [context.actor.spaceId] }),
      ]);
      return computerStatus(deps, context.actor, input.botId);
    }),
  };
}
