import { Suspense } from "react";
import { useCallSession } from "../../lib/calls/call-runtime-store";
import { lazyComponent } from "../../lib/platform/preload-recovery";

const CallCard = lazyComponent(() => import("./CallCard").then((module) => module.CallCard));
const CallReturnBar = lazyComponent(() =>
  import("./CallCard").then((module) => module.CallReturnBar),
);

/** Loads and renders the floating call window only while a call is active and expanded. */
export function LazyCallCard({ onSettings }: { onSettings: () => void }) {
  const call = useCallSession();
  if (!call || call.minimized) return null;
  return (
    <Suspense fallback={null}>
      <CallCard onSettings={onSettings} />
    </Suspense>
  );
}

/** Loads and renders the minimized return-to-call bar only while a call is minimized. */
export function LazyCallReturnBar() {
  const call = useCallSession();
  if (!call?.minimized) return null;
  return (
    <Suspense fallback={null}>
      <CallReturnBar />
    </Suspense>
  );
}
