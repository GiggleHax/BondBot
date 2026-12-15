import type { Bot } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import {
  Suspense,
  useCallback,
  useEffect,
  useReducer,
  useState,
  useSyncExternalStore,
} from "react";
import {
  hasUnseenFailure,
  markSeen,
  readSeen,
  seenKey,
} from "../../../lib/computers/computer-log-seen";
import { computerUpdates } from "../../../lib/computers/computer-updates";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import { multiviewOpenPreference } from "../../../lib/preferences/multiview-pref";
import { useQueryUserId, useSpaceQueries } from "../../../lib/query/query";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import type { MultiviewTiles } from "../multiview/use-multiview-tiles";
import type { ComputerLogRowProps } from "../sidebar/ComputerLogRow";
import type { ComputerVpnController } from "../use-computer-vpn";
import { FleetStatusTicker } from "./FleetStatusTicker";
import { useFleetInbox } from "./use-fleet-inbox";
import { useFleetOverview } from "./use-fleet-overview";

const MissionControlModal = lazyComponent(() =>
  import("./MissionControlModal").then((module) => module.MissionControlModal),
);
const ApprovalsInboxDrawer = lazyComponent(() =>
  import("./ApprovalsInboxDrawer").then((module) => module.ApprovalsInboxDrawer),
);
const ComputerLogDrawer = lazyComponent(() =>
  import("./ComputerLogDrawer").then((module) => module.ComputerLogDrawer),
);

/**
 * Coordinates Fleet Mission Control, Fleet Wall shortcut, and the Needs You Inbox
 * for the active shell without bloating Shell.tsx.
 */
export function useFleetShell({
  bots,
  vpn,
  multiview,
  openBot,
  openSpaceChat,
  openComputer,
  currentSpaceId,
}: {
  bots: readonly Bot[];
  vpn: ComputerVpnController;
  multiview: MultiviewTiles;
  openBot: (botId: string) => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  openComputer: (botId?: string, takeControl?: boolean) => Promise<boolean>;
  currentSpaceId: string | undefined;
}) {
  const [missionOpen, setMissionOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [logOpen, setLogOpenState] = useState(false);

  const fleet = useFleetOverview({ enabled: missionOpen, bots, vpn });
  const inbox = useFleetInbox({ enabled: inboxOpen });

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

  const openFleetWall = useCallback(() => {
    multiview.updateConfig((prev) => ({
      ...prev,
      wallGridMode: prev.wallGridMode ?? 9,
    }));
    multiviewOpenPreference.set(true);
  }, [multiview]);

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

  const takeoverBot = useCallback(
    (botId: string, spaceId?: string) => {
      if (spaceId && currentSpaceId && spaceId !== currentSpaceId) {
        multiviewOpenPreference.set(false);
        openSpaceChat(spaceId, `/app/${botId}`);
        return;
      }
      void openComputer(botId, true);
    },
    [currentSpaceId, openComputer, openSpaceChat],
  );

  const ticker = (
    <FleetStatusTicker
      overview={fleet.overview}
      inboxCount={inbox.items.length}
      onOpenMissionControl={() => setMissionOpen(true)}
      onOpenFleetWall={openFleetWall}
      onOpenInbox={() => setInboxOpen(true)}
    />
  );
  const computerLog: ComputerLogRowProps = {
    onOpen: () => setLogOpen(true),
    logMarker,
    hasEvents: (log.data?.events.length ?? 0) > 0,
    update: restarting,
    startedAt: restartStartedAt,
  };

  return {
    ticker,
    missionOpen,
    setMissionOpen,
    inboxOpen,
    setInboxOpen,
    logOpen,
    setLogOpen,
    computerLog,
    fleet,
    inbox,
    jumpToChat,
    openInMultiview,
    takeoverBot,
  };
}

export function FleetOverlays({
  fleetShell,
  bots,
  rpc,
}: {
  fleetShell: ReturnType<typeof useFleetShell>;
  bots: readonly Bot[];
  rpc: ReturnType<typeof createSpaceRpc>;
}) {
  return (
    <Suspense fallback={null}>
      {fleetShell.missionOpen ? (
        <MissionControlModal
          open={fleetShell.missionOpen}
          onOpenChange={fleetShell.setMissionOpen}
          overview={fleetShell.fleet.overview}
          loading={fleetShell.fleet.loading}
          bots={bots}
          rpc={rpc}
          onRefresh={fleetShell.fleet.refresh}
          onJumpToChat={fleetShell.jumpToChat}
          onOpenInMultiview={fleetShell.openInMultiview}
        />
      ) : null}
      {fleetShell.inboxOpen ? (
        <ApprovalsInboxDrawer
          open={fleetShell.inboxOpen}
          onOpenChange={fleetShell.setInboxOpen}
          items={fleetShell.inbox.items}
          loading={fleetShell.inbox.loading}
          onRefresh={fleetShell.inbox.refresh}
          onItemsResolved={(resolvedIds) => {
            const resolved = new Set(resolvedIds);
            fleetShell.inbox.setItems((prev) => prev.filter((item) => !resolved.has(item.id)));
          }}
          onTakeoverBot={fleetShell.takeoverBot}
        />
      ) : null}
      {fleetShell.logOpen ? (
        <ComputerLogDrawer open={fleetShell.logOpen} onOpenChange={fleetShell.setLogOpen} />
      ) : null}
    </Suspense>
  );
}
