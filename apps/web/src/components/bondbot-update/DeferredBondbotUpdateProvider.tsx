import type { ReactNode } from "react";
import { Suspense, useState } from "react";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import type { BondbotUpdateContextValue } from "./bondbot-update-context";
import { BondbotUpdateContext } from "./bondbot-update-context";

const BondbotUpdateRuntimeBridge = lazyComponent(() =>
  import("./BondbotUpdateProvider").then((m) => m.BondbotUpdateRuntimeBridge),
);

export function DeferredBondbotUpdateProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<BondbotUpdateContextValue | null>(null);
  return (
    <BondbotUpdateContext value={value}>
      <Suspense fallback={null}>
        <BondbotUpdateRuntimeBridge onChange={setValue} />
      </Suspense>
      {children}
    </BondbotUpdateContext>
  );
}
