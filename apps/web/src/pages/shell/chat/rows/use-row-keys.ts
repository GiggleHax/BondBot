import type { ThreadMessage } from "@rakazo/contracts";
import { useState } from "react";

const LIVE_PREFIX = "progress:";

type RowKeys = { ids: ReadonlySet<string>; live: readonly string[]; keys: Map<string, string> };

/**
 * A React key for each message. A finished reply takes over the key its live message had, so the
 * row stays mounted and its steps can fold in place instead of the whole row being drawn anew.
 */
export function useRowKeys(messages: readonly ThreadMessage[]): (id: string) => string {
  const [rows, setRows] = useState<RowKeys>(() => nextRowKeys(null, messages));
  // Compared as sets: a repeated id must not read as a change, or every render would set state again.
  const sameIds =
    new Set(messages.map((message) => message.id)).size === rows.ids.size &&
    messages.every((message) => rows.ids.has(message.id));
  if (!sameIds) {
    setRows(nextRowKeys(rows, messages));
  }
  return (id) => rows.keys.get(id) ?? id;
}

export function nextRowKeys(
  previous: RowKeys | null,
  messages: readonly Pick<ThreadMessage, "id" | "role" | "runId">[],
): RowKeys {
  const ids = new Set(messages.map((message) => message.id));
  const live = messages.filter(({ id }) => id.startsWith(LIVE_PREFIX)).map(({ id }) => id);
  const keys = new Map([...(previous?.keys ?? [])].filter(([id]) => ids.has(id)));
  for (const liveId of previous?.live ?? []) {
    if (ids.has(liveId)) continue;
    const finished = messages.findLast(
      (message) =>
        message.role === "bot" &&
        message.runId === liveId.slice(LIVE_PREFIX.length) &&
        !previous!.ids.has(message.id),
    );
    if (finished) keys.set(finished.id, previous!.keys.get(liveId) ?? liveId);
  }
  // A run that goes on after its reply needs a key of its own.
  const taken = new Set(keys.values());
  for (const liveId of live) {
    if (keys.has(liveId) || !taken.has(liveId)) continue;
    let turn = 2;
    while (taken.has(`${liveId}#${turn}`)) turn += 1;
    keys.set(liveId, `${liveId}#${turn}`);
  }
  return { ids, live, keys };
}
