import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ThreadMessage } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ArrowDown } from "lucide-react";
import type { Ref, RefObject } from "react";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";

/** Finished bot replies newer than `seenSeq`, oldest first. Live rows and the person's own do not count. */
/**
 * A message built from a live event has no seq until the next refresh brings the stored one, so a
 * missing seq reads as newer than everything stored instead of poisoning a comparison with NaN.
 */
function seqOrNewest(message: Pick<ThreadMessage, "seq">) {
  return typeof message.seq === "number" ? message.seq : Number.POSITIVE_INFINITY;
}

function repliesAfter(messages: readonly ThreadMessage[], seenSeq: number) {
  return messages.filter(
    (message) =>
      message.role === "bot" &&
      seqOrNewest(message) > seenSeq &&
      !message.id.startsWith("progress:") &&
      !message.id.startsWith("subagent:"),
  );
}

function newestSeq(messages: readonly ThreadMessage[]) {
  return messages.reduce(
    (newest, { id, seq }) =>
      id.startsWith("progress:") || typeof seq !== "number" ? newest : Math.max(newest, seq),
    -1,
  );
}

/**
 * How many replies arrived below what the reader has on screen since they left the end of the chat.
 * A reply whose top has come into view, above the jump button, has been reached and stops counting.
 */
export function useUnseenReplies(
  messages: readonly ThreadMessage[],
  atEnd: boolean,
  scrollRef: RefObject<HTMLElement | null>,
  buttonRef: RefObject<HTMLElement | null>,
) {
  const threadId = messages[0]?.threadId;
  // A chat opened in its history has no end to count from: what loads below is old, not new.
  const end = atEnd ? newestSeq(messages) : null;
  const [seen, setSeen] = useState({ threadId, seq: end });
  if (seen.threadId !== threadId || (end !== null && seen.seq !== end)) {
    setSeen({ threadId, seq: end });
  }
  const unseen = useMemo(
    () => (seen.seq === null ? [] : repliesAfter(messages, seen.seq)),
    [messages, seen.seq],
  );
  const markSeen = useCallback(() => {
    const line = buttonRef.current?.getBoundingClientRect().top;
    if (!unseen.length || line === undefined) return;
    let reached: number | null = null;
    for (const { id, seq } of unseen) {
      const row = scrollRef.current?.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
      if (row && row.getBoundingClientRect().top >= line) break;
      if (typeof seq === "number") reached = seq;
    }
    if (reached !== null) setSeen({ threadId, seq: reached });
  }, [unseen, threadId, scrollRef, buttonRef]);
  useLayoutEffect(markSeen, [markSeen]);
  return { unseen: atEnd ? 0 : unseen.length, markSeen };
}

/** Returns the reader to the newest message, and says how many arrived meanwhile. */
export function JumpToLatest({
  ref,
  hidden,
  unseen,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>;
  hidden: boolean;
  unseen: number;
  onClick: () => void;
}) {
  const { t } = useLingui();
  const count = unseen
    ? t`${plural(unseen, { one: "# new message", other: "# new messages" })}`
    : null;
  return (
    <Button
      ref={ref}
      variant="floating"
      size={count ? "lg" : "icon-lg"}
      aria-label={count ? t`${count}. Jump to latest` : t`Jump to latest`}
      aria-hidden={hidden}
      tabIndex={hidden ? -1 : 0}
      onClick={onClick}
      className={`absolute end-3 bottom-11 z-20 shadow-md md:end-[max(1.5rem,calc((100%_-_var(--chat-column-width))/2))] transition-[opacity,transform,background-color] duration-200 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${
        hidden ? "pointer-events-none translate-y-2 opacity-0" : "translate-y-0 opacity-100"
      }`}
    >
      <ArrowDown strokeWidth={1.8} className="size-[17px]" />
      {count ? <span className="pe-1 tabular-nums">{count}</span> : null}
    </Button>
  );
}
