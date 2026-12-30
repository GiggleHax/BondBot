import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { Bot } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useState } from "react";
import type { RpcClient } from "../../../lib/query/rpc";
import type { useComposerActions } from "../composer/use-composer-actions";
import type { useSpaceRoster } from "../sidebar/use-space-roster";
import type { useComputerVpn } from "../use-computer-vpn";
import type { useShellNavigation } from "../use-shell-navigation";
import type { useOpenSpaceChat } from "../use-space-switch";
import type { CreateBotDialogInput } from "./create-bot-dialog";
import { markPendingFocusBot } from "./create-bot-in-space";
import { createBotWithVpn } from "./create-bot-with-vpn";

/** Creates the bots from the new-bot dialog, opens the first and plays the entrance. */
export function useCreateBots({
  roster,
  navigate,
  navigationRevision,
  setPanel,
  openSpaceChat,
  refreshVpn,
  closeCreateDialog,
  startFocusPrompt,
}: {
  roster: ReturnType<typeof useSpaceRoster>;
  setPanel: (panel: null) => void;
  openSpaceChat: ReturnType<typeof useOpenSpaceChat>;
  refreshVpn: ReturnType<typeof useComputerVpn>["refreshVpn"];
  closeCreateDialog: () => void;
  startFocusPrompt: ReturnType<typeof useComposerActions>["startFocusPrompt"];
} & Pick<ReturnType<typeof useShellNavigation>, "navigate" | "navigationRevision">) {
  const [enteringBatch, setEnteringBatch] = useState<{
    bots: ReadonlyMap<string, number>;
    key: number;
    durationMs: number;
  } | null>(null);
  useTimeout(
    () => setEnteringBatch(null),
    enteringBatch ? enteringBatch.durationMs : null,
    enteringBatch?.key,
  );
  const enteringBots = enteringBatch?.bots;

  function openCreatedBot(bot: Bot) {
    roster.addCreatedBot(bot);
    navigate(`/app/${bot.id}`);
    setPanel(null);
  }
  function triggerCreatedBotsFx(created: readonly Bot[]) {
    if (created.length === 0) return;
    setEnteringBatch((current) => ({
      bots: new Map(created.map((bot, index) => [bot.id, index])),
      key: (current?.key ?? 0) + 1,
      durationMs: 600 + created.length * 90,
    }));
    void import("../../../lib/fx/bot-create-sounds").then((m) =>
      m.playBotCreateSounds(created.length),
    );
  }

  async function createBot(
    inputs: CreateBotDialogInput[],
    client: RpcClient,
    onItemCreated?: (index: number) => void,
  ) {
    const targetSpaceId = inputs[0]?.spaceId;
    const revision = navigationRevision.current;
    const created: Bot[] = [];
    try {
      for (let i = 0; i < inputs.length; i += 1) {
        const bot = await createBotWithVpn(client, inputs[i]!, refreshVpn);
        void import("../../../lib/preferences/bot-sound-assignments-pref").then((m) =>
          m.provisionBotSounds([bot.id]),
        );
        created.push(bot);
        if (!targetSpaceId) roster.addCreatedBot(bot);
        onItemCreated?.(i);
      }
    } catch (error) {
      if (created.length > 0) {
        void bestEffort("refresh bots after partial create", roster.refreshBots());
      }
      throw error;
    }
    const primary = created[0];
    closeCreateDialog();
    if (targetSpaceId) {
      if (primary && navigationRevision.current === revision) {
        markPendingFocusBot(primary.id);
        openSpaceChat(targetSpaceId, `/app/${primary.id}`);
      }
      return;
    }
    if (primary) {
      openCreatedBot(primary);
    }
    triggerCreatedBotsFx(created);
    if (primary) {
      await startFocusPrompt(primary.id);
    }
    await bestEffort("refresh bots after creating one", roster.refreshBots());
  }

  return { enteringBots, openCreatedBot, createBot };
}
