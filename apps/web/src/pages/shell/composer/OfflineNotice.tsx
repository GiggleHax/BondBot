import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { WifiOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import type { ConnectionMonitor } from "../../../lib/connection-status";
import { connectionMonitor } from "../../../lib/connection-status";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { sendQueue } from "../../../lib/send-queue";
import { voiceNotes } from "../../../lib/voice-notes/voice-notes";

type Waiting = { target: { botId: string } | { groupId: string }; state?: string };

/** Messages and voice notes of this chat that go out by themselves once connected. */
export function waitingToSend(rows: readonly Waiting[], target: ArtifactTarget): number {
  return rows.filter(
    (row) =>
      row.state !== "failed" &&
      row.state !== "confirm" &&
      ("groupId" in row.target
        ? "groupId" in target && row.target.groupId === target.groupId
        : "botId" in target && row.target.botId === target.botId),
  ).length;
}

/** Says the connection is gone, and what happens to messages sent meanwhile. Leaves by itself. */
export function OfflineNotice({
  target,
  monitor = connectionMonitor,
}: {
  target: ArtifactTarget;
  monitor?: ConnectionMonitor;
}) {
  const { t } = useLingui();
  const connection = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot);
  const sends = useSyncExternalStore(sendQueue.subscribe, sendQueue.getSnapshot);
  const notes = useSyncExternalStore(voiceNotes.subscribe, voiceNotes.getSnapshot);
  useEffect(() => monitor.start(), [monitor]);
  const offline = connection.level === "offline";
  const count = offline
    ? waitingToSend([...sends.items, ...notes.queue, ...notes.finishing], target)
    : 0;
  const state = connection.online ? t`Can't reach the server.` : t`You're offline.`;
  // The device can be online while the server is not answering; the wait is then on the server.
  const later = !count
    ? ""
    : connection.online
      ? t`${plural(count, { one: "# message will send when it answers.", other: "# messages will send when it answers." })}`
      : t`${plural(count, { one: "# message will send when you're back.", other: "# messages will send when you're back." })}`;
  return (
    // The region is always there, so its text is announced when it arrives.
    <div role="status">
      {offline ? (
        <div
          data-testid="offline-notice"
          className="pointer-events-auto mb-2 flex items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-body-sm text-foreground"
        >
          <WifiOff size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">{later ? `${state} ${later}` : state}</span>
        </div>
      ) : null}
    </div>
  );
}
