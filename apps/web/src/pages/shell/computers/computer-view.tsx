import { Trans } from "@lingui/react/macro";
import type { Bot, ComputerStatus } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { Loader2, Monitor } from "lucide-react";

export function ComputerWakeState({
  phase,
  bot,
}: {
  phase: "booting" | "connecting";
  bot?: Pick<Bot, "id" | "avatarSet" | "color">;
}) {
  return (
    <span
      data-testid={phase === "booting" ? "computer-wake-booting" : "computer-wake-connecting"}
      className="flex flex-col items-center justify-center gap-3 text-center"
    >
      <span aria-hidden className="relative inline-flex items-center justify-center">
        <span className="absolute -inset-2 rounded-full bg-primary/20 animate-ping motion-reduce:animate-none" />
        <span className="absolute -inset-1 rounded-full ring-2 ring-primary/35 animate-pulse motion-reduce:animate-none" />
        {bot ? (
          <BotAvatar avatarSet={bot.avatarSet} color={bot.color} identity={bot.id} size={40} />
        ) : (
          <span className="grid size-10 place-items-center rounded-full bg-primary/15 text-primary">
            <Monitor className="size-5" strokeWidth={1.8} />
          </span>
        )}
      </span>
      <span className="inline-flex items-center gap-2 text-body font-medium text-foreground">
        <Loader2
          size={14}
          className="animate-spin motion-reduce:animate-none text-primary"
          aria-hidden
        />
        <span>
          {phase === "booting" ? (
            <Trans>Booting live desktop…</Trans>
          ) : (
            <Trans>Connecting to the screen…</Trans>
          )}
        </span>
      </span>
      <span className="flex flex-col items-center gap-1.5">
        <span
          aria-hidden
          className="relative h-1 w-28 overflow-hidden rounded-full bg-foreground/10"
        >
          <span className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-primary/75 animate-pulse motion-reduce:animate-none" />
        </span>
        <span className="text-caption text-muted-foreground">
          {phase === "booting" ? <Trans>Waking computer</Trans> : <Trans>Opening live view</Trans>}
        </span>
      </span>
    </span>
  );
}

export function DesktopKindEmptyState({ className }: { className?: string }) {
  return (
    <div className={className}>
      <Trans>
        This bot runs on this computer, not a Linux desktop. Shell and files use your home folder.
      </Trans>
    </div>
  );
}

/**
 * Gates computer status, screen URL, and held frame on matching the target bot so
 * bot switches or stale state can never paint another bot's screen or status.
 */
export function resolveOwnedComputerScreen(
  botId: string,
  computer: ComputerStatus | null,
  embeddedScreenUrl: string | null,
  screenBotId?: string | null,
  heldScreen?: { url: string; key: string } | null,
): {
  computer: ComputerStatus | null;
  embeddedScreenUrl: string | null;
  heldScreen: { url: string; key: string } | null;
} {
  const ownedComputer = computer && (!computer.botId || computer.botId === botId) ? computer : null;
  const matchesScreenBot = screenBotId === undefined || screenBotId === botId;
  const active = Boolean(ownedComputer && matchesScreenBot);
  return {
    computer: ownedComputer,
    embeddedScreenUrl: active ? embeddedScreenUrl : null,
    heldScreen: active ? (heldScreen ?? null) : null,
  };
}
