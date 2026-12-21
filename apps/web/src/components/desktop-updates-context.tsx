import type { DesktopUpdateState } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { createContext, Suspense, useContext, useState } from "react";
import { desktopBridge } from "../lib/platform/desktop";
import { lazyComponent } from "../lib/platform/preload-recovery";

export interface DesktopUpdatesContextValue {
  state: DesktopUpdateState | null;
  busy: boolean;
  installing: boolean;
  error: string | null;
  failureSeq: number;
  act: (action: "check" | "install") => Promise<void>;
  confirmedCheck: string | null;
}

export const UpdatesContext = createContext<DesktopUpdatesContextValue | null>(null);

const DesktopUpdatesRuntimeBridge = lazyComponent(() =>
  import("./DesktopUpdates").then((module) => module.DesktopUpdatesRuntimeBridge),
);

/** Loads desktop auto-update state only inside the Electron desktop shell. */
export function DeferredDesktopUpdatesProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<DesktopUpdatesContextValue | null>(null);
  const hasDesktopUpdates = Boolean(desktopBridge()?.update);
  return (
    <UpdatesContext.Provider value={value}>
      {hasDesktopUpdates ? (
        <Suspense fallback={null}>
          <DesktopUpdatesRuntimeBridge onChange={setValue} />
        </Suspense>
      ) : null}
      {children}
    </UpdatesContext.Provider>
  );
}

export function useDesktopAppVersion(): string | null {
  return useContext(UpdatesContext)?.state?.currentVersion ?? null;
}

export function useSidebarUpdate() {
  const updates = useContext(UpdatesContext);
  const phase = updates?.state?.phase;
  const downloading = phase === "available" || phase === "downloading";
  const installing = phase === "installing" || Boolean(updates?.installing);
  const percent = downloading ? Math.max(0, Math.min(100, updates?.state?.percent ?? 0)) : null;
  return {
    available: downloading || phase === "ready" || installing,
    downloading,
    installing,
    percent,
    busy: updates?.busy ?? false,
    install: () => {
      void updates?.act("install");
    },
  };
}
