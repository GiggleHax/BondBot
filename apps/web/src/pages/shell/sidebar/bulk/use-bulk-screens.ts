import type { Bot } from "@rakazo/contracts";
import { useCallback, useMemo } from "react";
import { multiviewOpenPreference } from "../../../../lib/preferences/multiview-pref";
import { openBotsInMultiviewConfig } from "../../multiview/multiview-state";
import type { useMultiviewTiles } from "../../multiview/use-multiview-tiles";
import type { BulkBotTarget } from "../bulk-bot-actions";
import type { useBulkBotSelection } from "../use-bulk-bot-selection";

/** Shows the computers of the bots picked in the sidebar side by side. */
export function useBulkScreens({
  bots,
  currentSpaceId,
  activeBotId,
  isMobile,
  multiview,
  bulk,
  bulkBots,
  orderedVisibleBotIds,
  setMobileSidebarOpen,
}: {
  bots: readonly Bot[];
  currentSpaceId: string | null | undefined;
  activeBotId: string | undefined;
  isMobile: boolean;
  multiview: ReturnType<typeof useMultiviewTiles>;
  bulk: ReturnType<typeof useBulkBotSelection>;
  bulkBots: readonly BulkBotTarget[];
  orderedVisibleBotIds: readonly string[];
  setMobileSidebarOpen: (open: boolean) => void;
}) {
  // Only the open space's bots can be tiled.
  const liveBotIds = useMemo(
    () =>
      new Set(
        bots
          .filter((bot) => !bot.archivedAt && (!currentSpaceId || bot.spaceId === currentSpaceId))
          .map((bot) => bot.id),
      ),
    [bots, currentSpaceId],
  );
  const openBulkScreens = useCallback(
    (targets: readonly BulkBotTarget[]) => {
      const selected = new Set(
        targets.map((target) => target.id).filter((id) => liveBotIds.has(id)),
      );
      const ordered = orderedVisibleBotIds.filter((id) => selected.has(id));
      const targetIds = ordered.length > 0 ? ordered : [...selected];
      if (targetIds.length === 0) return;
      multiview.updateConfig((prev) =>
        openBotsInMultiviewConfig(prev, targetIds, bots, activeBotId, isMobile),
      );
      setMobileSidebarOpen(false);
      bulk.clearSelection();
      multiviewOpenPreference.set(true);
    },
    [
      activeBotId,
      bots,
      bulk,
      isMobile,
      liveBotIds,
      multiview,
      orderedVisibleBotIds,
      setMobileSidebarOpen,
    ],
  );
  return { openBulkScreens, canOpenBulkScreens: bulkBots.some((bot) => liveBotIds.has(bot.id)) };
}
