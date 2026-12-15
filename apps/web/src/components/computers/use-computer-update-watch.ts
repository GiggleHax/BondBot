import type { ComputerUpdate } from "@rakazo/contracts";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { computerUpdates } from "../../lib/computers/computer-updates";

/** Follows the Space's computer updates and calls `onCompleted` when one finishes or fails. */
export function useComputerUpdateWatch(onCompleted: () => void): void {
  const { updates } = useSyncExternalStore(computerUpdates.subscribe, computerUpdates.getSnapshot);
  const previous = useRef<ComputerUpdate[]>([]);
  const completed = useEffectEvent(onCompleted);
  useEffect(() => computerUpdates.watch(), []);
  useEffect(() => {
    if (
      previous.current.some(
        (old) =>
          old.status !== "failed" &&
          (!updates.some((item) => item.id === old.id) ||
            updates.some((item) => item.id === old.id && item.status === "failed")),
      )
    )
      completed();
    previous.current = updates;
  }, [updates]);
}
