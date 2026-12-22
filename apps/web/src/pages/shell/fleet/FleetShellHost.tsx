import type { Bot } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useReducer, useState, useSyncExternalStore } from "react";
import {
  hasUnseenFailure,
  markSeen,
  readSeen,
  seenKey,
} from "../../../lib/computers/computer-log-seen";
import { computerUpdates } from "../../../lib/computers/computer-updates";
import { multiviewOpenPreference } from "../../../lib/preferences/multiview-pref";
import { useQueryUserId, useSpaceQueries } from "../../../lib/query/query";
import type { MultiviewTiles } from "../multiview/use-multiview-tiles";
import type { ComputerLogRowProps } from "../sidebar/ComputerLogRow";
import type { ComputerVpnController } from "../use-computer-vpn";
import { useFleetOverview } from "./use-fleet-overview";

/**
 * Coordinates Fleet Mission Control and the computer log for the active shell without bloating Shell.tsx.
 */
export function useFleetShell({
  bots,
  vpn,
  multiview,
  openBot,
  openSpaceChat,
  currentSpaceId,
}: {
  bots: readonly Bot[];
  vpn: ComputerVpnController;
  multiview: MultiviewTiles;
  openBot: (botId: string) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  currentSpaceId: string | undefined;
}) {
  const [missionOpen, setMissionOpen] = useState(false);
  const [logOpen, setLogOpenState] = useState(false);

  const fleet = useFleetOverview({ enabled: missionOpen, bots, vpn });

  const userId = useQueryUserId();
  // The same read as the open log's, so the marker and the cards agree.
  const log = useQuery(useSpaceQueries().computer.log.queryOptions({ input: {} }));
  const { updates, openId } = useSyncExternalStore(
    computerUpdates.subscribe,
    computerUpdates.getSnapshot,
  );
  const seen = userId && currentSpaceId ? seenKey(userId, currentSpaceId) : null;
  // Storage is read on every render; this only asks for one after the log is opened or closed.
  const [, seenChanged] = useReducer((count: number) => count + 1, 0);
  const events = log.data?.events;
  const logMarker = seen ? hasUnseenFailure(events ?? [], readSeen(seen)) : false;
  // Whatever the open log showed has been seen, including failures that arrived while it was open.
  const setLogOpen = useCallback(
    (open: boolean) => {
      if (seen && events) {
        markSeen(seen, events);
        seenChanged();
      }
      setLogOpenState(open);
    },
    [seen, events],
  );
  // An update or recovery the person starts opens the log, as its dialog used to; failures never do.
  useEffect(() => {
    if (openId === null) return;
    setLogOpen(true);
    computerUpdates.open(null);
  }, [openId, setLogOpen]);
  const restarting =
    updates.find((update) => update.status === "running" || update.status === "queued") ?? null;
  const restartStartedAt = restarting
    ? (log.data?.events.find(
        (event) => event.operationId === restarting.id && event.kind === "started",
      )?.at ?? null)
    : null;

  const jumpToChat = useCallback(
    (botId: string, spaceId?: string) => {
      multiviewOpenPreference.set(false);
      if (spaceId && currentSpaceId && spaceId !== currentSpaceId) {
        openSpaceChat(spaceId, `/app/${botId}`);
      } else {
        openBot(botId);
      }
    },
    [currentSpaceId, openBot, openSpaceChat],
  );

  const openInMultiview = useCallback(
    (botId: string) => {
      multiview.updateConfig((prev) => {
        const nextIds = prev.tileBotIds.includes(botId)
          ? prev.tileBotIds
          : [botId, ...prev.tileBotIds].slice(0, 4);
        return {
          ...prev,
          wallGridMode: null,
          tileBotIds: nextIds,
        };
      });
      multiviewOpenPreference.set(true);
    },
    [multiview],
  );

  const computerLog: ComputerLogRowProps = {
    onOpen: () => setLogOpen(true),
    logMarker,
    hasEvents: (log.data?.events.length ?? 0) > 0,
    update: restarting,
    startedAt: restartStartedAt,
  };

  return {
    missionOpen,
    setMissionOpen,
    logOpen,
    setLogOpen,
    computerLog,
    fleet,
    jumpToChat,
    openInMultiview,
  };
}
