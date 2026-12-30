import { ORPCError } from "@orpc/server";
import type { PrismaClient } from "@rakazo/db";
import { isPrivateBot, resolvePendingPromptsForComputer, runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { SupervisorVpnBridgeState, SupervisorVpnEnv } from "../computer-vpn.js";
import { setSupervisorHomeVpn, supervisorVpnCredentials } from "../computer-vpn.js";

export const COMPUTER_VPN_SELECT = {
  id: true,
  userId: true,
  scope: true,
  homeKey: true,
  state: true,
  vpnProfile: true,
  vpnLocked: true,
  vpnFallbackProfiles: true,
  vpnAutoFallback: true,
} as const;

/**
 * The computer whose VPN a person sees for a bot: on a private bot their own, once they have
 * one. It keeps the mode of the bot's computer, which is the one the bot's settings change.
 */
export function viewerVpnComputer<T extends { scope: string }>(bot: {
  conversationMode?: string | null;
  computer: T | null;
  memberComputers: T[];
}): T | null {
  const own = isPrivateBot(bot) ? bot.memberComputers[0] : undefined;
  return own && bot.computer ? { ...own, scope: bot.computer.scope } : bot.computer;
}

/**
 * Gives every member's own computer the VPN and Kill Switch of their private bot, whose settings
 * its computer holds. A computer made meanwhile waits on the bot's row and copies them itself
 * (see createMemberComputer). Rejects when the host could not apply one, so the person can retry.
 */
export async function applyBotVpnToMemberComputers(
  prisma: PrismaClient,
  env: SupervisorVpnEnv | undefined,
  botId: string,
) {
  // Without the Docker supervisor no computer has a VPN.
  if (!supervisorVpnCredentials(env)) return [];
  const computers = await runAsSystem("vpn.member_computers", () =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bots WHERE id = ${botId} FOR NO KEY UPDATE`;
      const bot = await tx.bot.findUnique({
        where: { id: botId },
        select: {
          conversationMode: true,
          computer: { select: COMPUTER_VPN_SELECT },
          memberComputers: { select: COMPUTER_VPN_SELECT },
        },
      });
      if (!bot?.computer || !isPrivateBot(bot)) return [];
      const { vpnProfile, vpnLocked, vpnFallbackProfiles, vpnAutoFallback } = bot.computer;
      const vpn = {
        vpnProfile,
        vpnLocked,
        vpnFallbackProfiles: vpnFallbackProfiles ?? [],
        vpnAutoFallback,
      };
      await tx.computer.updateMany({
        where: { id: { in: bot.memberComputers.map((computer) => computer.id) } },
        data: vpn,
      });
      for (const computer of bot.memberComputers) {
        if (computer.vpnProfile !== vpnProfile)
          await resolvePendingPromptsForComputer(tx, computer.id, "switched", {
            resolvedProfile: vpnProfile,
          });
      }
      return bot.memberComputers.map((computer) => ({ ...computer, ...vpn }));
    }),
  );
  const applied = await Promise.allSettled(
    computers.map(async (computer) => ({
      computer,
      bridge: await setSupervisorHomeVpn(env, computer.homeKey, {
        profile: computer.vpnProfile,
        locked: computer.vpnLocked,
      }),
    })),
  );
  const done: Array<{ computer: (typeof computers)[number]; bridge: SupervisorVpnBridgeState }> =
    [];
  for (const [index, result] of applied.entries()) {
    if (result.status === "fulfilled") done.push(result.value);
    else
      getLogger().error("member computer VPN update failed", result.reason, {
        "bot.id": botId,
        "computer.id": computers[index]?.id,
      });
  }
  if (done.length < computers.length) {
    throw new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "The VPN could not be changed on every member's computer. Try again.",
    });
  }
  return done;
}
