import { useLingui } from "@lingui/react/macro";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rakazo/ui-web";
import type { PendingVpnChoice } from "../computer-vpn-control";
import type { ComputerVpnController } from "../use-computer-vpn";

export function TeamComputerVpnDialog({
  choice,
  busy,
  onClose,
  onConfirm,
}: {
  choice: PendingVpnChoice | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (switchToDedicated: boolean) => void;
}) {
  const { t } = useLingui();
  return (
    <Dialog open={Boolean(choice)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{`Separate computer for ${choice?.botName ?? ""}?`}</DialogTitle>
          <DialogDescription>
            {`${choice?.botName ?? "This bot"} shares the Team Computer with your other bots. Use ${choice?.label ?? "this VPN"} for just this bot, or for everyone on it?`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button
            className="h-auto min-h-8 py-1.5 whitespace-normal wrap-anywhere"
            disabled={busy}
            onClick={() => onConfirm(true)}
          >
            {`Only ${choice?.botName ?? "this bot"} (own computer)`}
          </Button>
          <Button
            variant="outline"
            className="h-auto min-h-8 py-1.5 whitespace-normal wrap-anywhere"
            disabled={busy}
            onClick={() => onConfirm(false)}
          >
            Everyone on the Team Computer
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t`Cancel`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Asks where a VPN picked on the Team computer should go, then applies it. */
export function TeamComputerVpnChoice({
  vpn,
  choice,
  onClose,
}: {
  vpn: ComputerVpnController;
  choice: PendingVpnChoice | null;
  onClose: () => void;
}) {
  return (
    <TeamComputerVpnDialog
      choice={choice}
      busy={Boolean(choice && vpn.pendingBotId === choice.botId)}
      onClose={onClose}
      onConfirm={(switchToDedicated) => {
        if (!choice) return;
        onClose();
        void vpn.setBotVpn({
          botId: choice.botId,
          profile: choice.profile,
          locked: choice.locked,
          switchToDedicated,
        });
      }}
    />
  );
}
