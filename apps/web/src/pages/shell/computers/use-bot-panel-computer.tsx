import { Suspense, useMemo, useRef } from "react";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import type { useSpaceRoster } from "../sidebar/use-space-roster";
import type { useActiveChat } from "../use-active-chat";
import type { useShellSettings } from "../use-shell-settings";
import type { useComputerControls, useComputerState } from "./use-computer";

const BotUsageLine = lazyComponent(() =>
  import("../bots/bot-usage-line").then((m) => m.BotUsageLine),
);
const ShellComputerPanel = lazyComponent(() =>
  import("./shell-computer-panel").then((m) => m.ShellComputerPanel),
);

/** The bot panel's computer: its preview, usage line and disk action. */
export function useBotPanelComputer({
  botPanelOpen,
  active,
  multiviewOpen,
  computerState,
  computerControls,
  screenDockActive,
  bootstrapMe,
  setBootstrapMe,
  openSettings,
}: {
  botPanelOpen: boolean;
  active: ReturnType<typeof useActiveChat>["active"];
  multiviewOpen: boolean;
  computerState: ReturnType<typeof useComputerState>;
  computerControls: ReturnType<typeof useComputerControls>;
  screenDockActive: boolean;
  openSettings: ReturnType<typeof useShellSettings>["openSettings"];
} & Pick<ReturnType<typeof useSpaceRoster>, "bootstrapMe" | "setBootstrapMe">) {
  const openExpandStorageRef = useRef(computerControls.openExpandStorage);
  openExpandStorageRef.current = computerControls.openExpandStorage;
  const onExpandDisk = useMemo(
    () =>
      botPanelOpen && active && !multiviewOpen
        ? () => openExpandStorageRef.current(active)
        : undefined,
    [botPanelOpen, active, multiviewOpen],
  );
  const computerUsage = useMemo(
    () =>
      botPanelOpen && active ? (
        <Suspense fallback={null}>
          <BotUsageLine
            key={active.id}
            botId={active.id}
            computer={computerState.computer}
            onExpandDisk={onExpandDisk}
          />
        </Suspense>
      ) : null,
    [botPanelOpen, active, computerState.computer, onExpandDisk],
  );
  const computerPanel = useMemo(
    () =>
      botPanelOpen && active && !multiviewOpen ? (
        <Suspense fallback={null}>
          <ShellComputerPanel
            active={active}
            computerControls={computerControls}
            screenBotId={computerState.screenBotId ?? null}
            shownAbove={screenDockActive}
            bootstrapMe={bootstrapMe}
            setBootstrapMe={setBootstrapMe}
            openSettings={openSettings}
          />
        </Suspense>
      ) : null,
    [
      botPanelOpen,
      active,
      multiviewOpen,
      computerControls,
      computerState.screenBotId,
      screenDockActive,
      bootstrapMe,
      setBootstrapMe,
      openSettings,
    ],
  );
  return { onExpandDisk, computerUsage, computerPanel };
}
