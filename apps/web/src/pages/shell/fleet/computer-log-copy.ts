import { useLingui } from "@lingui/react/macro";
import type { ComputerUpdate } from "@rakazo/contracts";

type Stage = ComputerUpdate["stage"];

/** The words the computer log and the fleet strip use for computers, steps and reasons. */
export function useComputerLogCopy() {
  const { t } = useLingui();
  const stages: Record<Stage, string> = {
    preparing: t`Getting ready`,
    saving: t`Saving your workspace`,
    recreating: t`Recreating the computer`,
    restoring: t`Restoring your workspace`,
    reconnecting: t`Reconnecting`,
  };
  const stage = (value: Stage) => stages[value];
  return {
    stage,
    /** A team computer is the team's; an archived bot leaves no name to show. */
    computer: ({ mode, name }: { mode: "team" | "dedicated"; name: string }) =>
      mode === "team" ? t`Team computer` : name ? t`${name}’s computer` : t`A computer`,
    action: (action: "update" | "recover" | "boot") =>
      action === "update" ? t`Update` : action === "recover" ? t`Recovery` : t`Start`,
    actionFailed: (action: "update" | "recover" | "boot") =>
      action === "update"
        ? t`Update failed`
        : action === "recover"
          ? t`Recovery failed`
          : t`Start failed`,
    failure: (reason: string, at: Stage | null) => {
      switch (reason) {
        case "host_firewall":
          return t`The firewall rules were missing on the server, so the computer could not start.`;
        case "provider_unavailable":
          return t`The computer provider did not bring the computer up in time.`;
        case "provider_unresponsive":
          return t`The computer provider did not answer.`;
        case "allowance_used":
          return t`This month's computer allowance is used up.`;
        case "workspace_too_large":
          return t`The computer's files are too large to save.`;
        case "interrupted":
          return t`It was interrupted before it finished.`;
        default: {
          if (!at) return t`Something went wrong.`;
          const step = stage(at);
          return t`Something went wrong at ${step}.`;
        }
      }
    },
    stop: (reason: string) => {
      switch (reason) {
        case "container_missing":
          return t`The computer was missing, so it was started again.`;
        case "unresponsive":
          return t`The computer stopped answering and was restarted.`;
        case "restarted":
          return t`The computer restarted unexpectedly.`;
        case "host_restarted":
          return t`The server it runs on restarted.`;
        case "allowance_used":
          return t`This month's computer allowance is used up.`;
        case "active_limit":
          return t`It reached the longest time a computer can run at once.`;
        default:
          return t`It stopped unexpectedly.`;
      }
    },
  };
}
