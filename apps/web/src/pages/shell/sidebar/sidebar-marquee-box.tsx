import { cn } from "@rakazo/ui-web";
import type { MarqueeRect } from "./use-bulk-bot-selection";

/** The box drawn while dragging over the chat list to pick several bots. */
export function SidebarMarqueeBox({
  rect,
  className,
}: {
  rect: MarqueeRect | null;
  className?: string;
}) {
  if (!rect) return null;
  const { left, top, width, height } = rect;
  return (
    <div
      aria-hidden="true"
      data-testid="sidebar-marquee-box"
      className={cn(
        "pointer-events-none fixed z-50 rounded border border-primary/80 bg-primary/15",
        className,
      )}
      style={{ left, top, width, height }}
    />
  );
}
