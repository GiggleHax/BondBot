import type { ReactNode } from "react";
import { useLayoutEffect, useRef } from "react";
import { dismissGhost, lifelessCopy, riseIn } from "../../../../lib/motion/quiet-motion";
import { useOnLeave } from "../../../../lib/motion/use-motion";

const chatIn = (box: HTMLElement) => box.querySelector<HTMLElement>('[data-testid="transcript"]');

/**
 * The open chat's place. Key it by chat: the one that opens rises in while the one it replaces
 * fades out under it, so the column is never empty in between.
 */
export function ChatSwitchFade({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) riseIn(chatIn(box.current), 6, 220);
  }, []);
  useOnLeave(box, (element) => {
    const chat = chatIn(element);
    const column = element.closest<HTMLElement>('[data-space-switch="main"]');
    return chat && column ? leaveChat(chat, column) : undefined;
  });
  return (
    <div ref={box} className={className}>
      {children}
    </div>
  );
}

/** Copies only the messages in view: a long chat would be slow to copy whole. */
function leaveChat(chat: HTMLElement, column: HTMLElement): HTMLElement {
  const view = chat.getBoundingClientRect();
  const home = column.getBoundingClientRect();
  const ghost = chat.cloneNode(false) as HTMLElement;
  ghost.removeAttribute("data-testid");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.dataset.motionGhost = "chat";
  Object.assign(ghost.style, {
    position: "absolute",
    display: "block",
    left: `${view.left - home.left}px`,
    top: `${view.top - home.top}px`,
    width: `${view.width}px`,
    height: `${view.height}px`,
    padding: "0",
    overflow: "hidden",
    pointerEvents: "none",
  });
  for (const row of chat.children) {
    if (!(row instanceof HTMLElement)) continue;
    const rect = row.getBoundingClientRect();
    if (rect.top > view.bottom) break;
    if (rect.bottom < view.top) continue;
    const copy = lifelessCopy(row);
    Object.assign(copy.style, {
      left: `${rect.left - view.left}px`,
      top: `${rect.top - view.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    ghost.append(copy);
  }
  for (const stale of column.querySelectorAll(':scope > [data-motion-ghost="chat"]'))
    stale.remove();
  column.append(ghost);
  return dismissGhost(ghost, [{ opacity: 1 }, { opacity: 0 }], 130);
}
