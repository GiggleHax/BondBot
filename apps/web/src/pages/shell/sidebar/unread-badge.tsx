import { cn } from "@rakazo/ui-web";
import type { ComponentProps, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { dismissGhost, leaveGhost, play, riseIn } from "../../../lib/motion/quiet-motion";
import { useOnChange, useOnLeave } from "../../../lib/motion/use-motion";

const label = (count: number) => (count > 999 ? "999+" : count > 0 ? String(count) : "");

/**
 * How many messages wait in a chat, as a pill. A chat only marked unread has none to count and
 * keeps a plain dot. Stays mounted while there is nothing unread, so it can tell a new arrival
 * from one that was already waiting when the list appeared.
 */
export function UnreadBadge({
  unread,
  count,
  className,
}: {
  unread: boolean | undefined;
  count: number | undefined;
  className?: string;
}) {
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);
  return unread ? <Pill count={count ?? 0} className={className} settled={settled} /> : null;
}

function Pill({
  count,
  className,
  settled,
}: {
  count: number;
  className?: string;
  settled: RefObject<boolean>;
}) {
  const pill = useRef<HTMLSpanElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (settled.current)
      play(pill.current, [{ transform: "scale(0)" }, { transform: "none" }], 220);
  }, [settled]);
  useOnLeave(pill, (element) => {
    const row = element.closest<HTMLElement>("[data-roster-row]");
    if (!row) return undefined;
    return dismissGhost(
      leaveGhost(element, row),
      [
        { transform: "none", opacity: 1 },
        { transform: "scale(.3)", opacity: 0 },
      ],
      150,
      { easing: "ease-in" },
    );
  });
  // The old number rolls out above as the new one comes up from below.
  useOnChange(count, (was) => {
    if (!pill.current || !number.current || was < 1 || count <= was) return;
    for (const stale of pill.current.querySelectorAll(":scope > [data-motion-ghost]")) {
      stale.remove();
    }
    for (const animation of number.current.getAnimations?.() ?? []) animation.cancel();
    const old = leaveGhost(number.current, pill.current);
    old.textContent = label(was);
    dismissGhost(old, [{ transform: "none" }, { transform: "translateY(-140%)" }], 260, {
      easing: "cubic-bezier(.22,1,.36,1)",
    });
    play(number.current, [{ transform: "translateY(140%)" }, { transform: "none" }], 260);
  });
  return (
    <span
      ref={pill}
      aria-hidden="true"
      data-roster-unread-dot
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-unread text-caption font-semibold text-background tabular-nums",
        count > 0 ? "h-5 min-w-5 px-1.5" : "size-2",
        className,
      )}
    >
      {count > 0 ? (
        <span ref={number} className="inline-block">
          {label(count)}
        </span>
      ) : null}
    </span>
  );
}

/** A chat's last line in the list, which slides up when a message it did not have arrives. */
export function PreviewLine({ arrived, ...props }: ComponentProps<"div"> & { arrived: number }) {
  const line = useRef<HTMLDivElement>(null);
  useOnChange(arrived, (was) => {
    if (arrived > was) riseIn(line.current);
  });
  return <div {...props} ref={line} />;
}
