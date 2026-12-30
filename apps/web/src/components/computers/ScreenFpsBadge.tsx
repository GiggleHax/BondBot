import { useCallback, useEffect, useRef, useState } from "react";
import { screenFrameFps } from "../../lib/computers/computer-screen";
import { useEventListener } from "../../lib/use-event-listener";

/** Tracks frame-rate reports posted by the embedded screen iframe without overlaying it. */
export function useScreenFps({
  active,
  screenUrl,
  externalRef,
}: {
  active: boolean;
  screenUrl?: string | null;
  externalRef?: (frame: HTMLIFrameElement | null) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [fps, setFps] = useState<number | null>(null);

  const ref = useCallback(
    (frame: HTMLIFrameElement | null) => {
      frameRef.current = frame;
      externalRef?.(frame);
    },
    [externalRef],
  );

  useEffect(() => {
    void active;
    void screenUrl;
    setFps(null);
  }, [active, screenUrl]);

  useEventListener(window, "message", (event) => {
    if (!active || !event.source) return;
    if (frameRef.current?.contentWindow !== event.source) return;
    const next = screenFrameFps(event.data);
    if (next !== null) setFps(next);
  });

  return { fps: active ? fps : null, ref };
}

/** Compact live frame-rate pill rendered outside the computer screen viewport. */
export function ScreenFpsBadge({ fps }: { fps: number | null }) {
  if (fps === null) return null;
  return (
    <span
      data-testid="computer-screen-fps"
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted/80 px-2 py-0.5 font-mono text-caption text-muted-foreground tabular-nums ring-1 ring-border/60"
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${fps > 0 ? "bg-emerald-500" : "bg-warning"}`}
      />
      {fps} fps
    </span>
  );
}
