import type { Bot } from "@rakazo/contracts";
import { Suspense } from "react";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import type { useFleetShell } from "./FleetShellHost";

const MissionControlModal = lazyComponent(() =>
  import("./MissionControlModal").then((module) => module.MissionControlModal),
);
const ApprovalsInboxDrawer = lazyComponent(() =>
  import("./ApprovalsInboxDrawer").then((module) => module.ApprovalsInboxDrawer),
);
const ComputerLogDrawer = lazyComponent(() =>
  import("./ComputerLogDrawer").then((module) => module.ComputerLogDrawer),
);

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
