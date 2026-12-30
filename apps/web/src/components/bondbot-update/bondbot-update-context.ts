import type { BondbotUpdateAvailability, BondbotUpdateJob } from "@rakazo/contracts";
import { createContext, useContext } from "react";

export interface BondbotUpdateContextValue {
  availability: BondbotUpdateAvailability | null;
  job: BondbotUpdateJob | null;
  /** True while an update that has not been skipped is offered, or one is under way. */
  showUpdate: boolean;
  /** True when the Rakazo upstream base has moved significantly ahead and has not been dismissed. */
  showUpstreamNotice: boolean;
  /** True when a version update is offered (even if already started). */
  canOpenPopover: boolean;
  /** True when the server already updated past this tab's loaded version and a reload is needed. */
  clientNeedsReload?: boolean;
  isUpdating: boolean;
  reconnecting: boolean;
  reloading: boolean;
  applyPending: boolean;
  applyError: string | null;
  checking: boolean;
  skippedVersion: string | null;
  checkNow: () => Promise<void>;
  startUpdate: () => void;
  skipCurrentUpdate: () => void;
  dismissReloadNotice?: () => void;
  dismissUpstreamNotice: () => void;
  reloadApp: () => void;
}

export const BondbotUpdateContext = createContext<BondbotUpdateContextValue | null>(null);

export function useBondbotUpdate(): BondbotUpdateContextValue | null {
  return useContext(BondbotUpdateContext);
}
