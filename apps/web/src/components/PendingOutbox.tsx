// Local addition: a send lands in the chat immediately, then uploads with speed and a bar.
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { isModelRequiredSendError } from "@rakazo/core";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ArtifactTarget } from "../lib/pages/artifact-open";
import type { SendItem } from "../lib/send-queue";
import { sendQueue } from "../lib/send-queue";
import { UploadMeter } from "./UploadMeter";

function sameTarget(item: SendItem, target: ArtifactTarget): boolean {
  return "groupId" in item.target
    ? "groupId" in target && item.target.groupId === target.groupId
    : "botId" in target && item.target.botId === target.botId;
}

function label(item: SendItem, online: boolean): string {
  if (item.state === "failed") return item.error ?? "Could not send";
  if (item.state === "confirm") return "This model can't read images";
  if (!online) return "Waiting for connection";
  if (item.state === "pending") {
    return item.retryAt
      ? item.error
        ? `Retrying: ${item.error}`
        : "Will retry soon"
      : "Waiting for connection";
  }
  return "Sending";
}

/** Text alone is usually there before a meter could be read, so its meter waits a moment. */
function LateMeter(props: ComponentProps<typeof UploadMeter>) {
  const [late, setLate] = useState(false);
  useTimeout(() => setLate(true), late ? null : 700);
  return late ? <UploadMeter {...props} /> : null;
}

function isSideThreadTarget(target: ArtifactTarget): boolean {
  return "sideThreadId" in target && Boolean(target.sideThreadId);
}

/** Messages already handed to the chat, still waiting to reach the server. */
export function PendingOutbox(props: {
  target: ArtifactTarget;
  /** Who sent it, as the stored message will say; left out when the message above says so. */
  senderLabel?: ReactNode;
  onConnectModel?: () => void;
}) {
  if (isSideThreadTarget(props.target)) return null;
  return <PendingOutboxContent {...props} />;
}

function PendingOutboxContent({
  target,
  senderLabel,
  onConnectModel,
}: {
  target: ArtifactTarget;
  senderLabel?: ReactNode;
  onConnectModel?: () => void;
}) {
  const state = useSyncExternalStore(sendQueue.subscribe, sendQueue.getSnapshot);
  useEffect(() => sendQueue.start(), []);
  const items = state.items.filter((item) => sameTarget(item, target));
  const last = useRef<HTMLDivElement>(null);
  const keys = items.map((item) => item.clientNonce).join(",");
  // What already waited when the chat opened was not sent just now.
  const shown = useRef(keys);
  useLayoutEffect(() => {
    const before = shown.current.split(",");
    const fresh = keys.split(",").filter((key) => key && !before.includes(key));
    shown.current = keys;
    const row = last.current;
    if (fresh.length === 0 || !row) return;
    const chat = row.closest('[data-testid="transcript"]');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [keys]);
  if (items.length === 0) return null;
  return (
    <div data-testid="pending-outbox" className="flex flex-col gap-2">
      {items.map((item, at) => {
        const previews = state.previews[item.clientNonce] ?? [];
        const otherFiles = item.files.filter((file) => !file.mimeType.startsWith("image/"));
        const waiting = !state.online || item.state === "pending";
        const Meter =
          item.files.length === 0 &&
          state.online &&
          !item.retryAt &&
          (item.state === "pending" || item.state === "uploading")
            ? LateMeter
            : UploadMeter;
        return (
          <div
            key={item.clientNonce}
            ref={at === items.length - 1 ? last : undefined}
            data-testid="pending-outbox-item"
            className="flex flex-col items-start gap-1"
          >
            {at === 0 && senderLabel ? <div className="-mb-1">{senderLabel}</div> : null}
            <div className="flex max-w-[min(84%,max(39rem,65%))] flex-col items-start gap-1">
              {previews.length > 0 ? (
                <div data-sent-files="" className="flex flex-wrap gap-1">
                  {previews.map((url, index) => (
                    <img
                      key={url}
                      src={url}
                      alt=""
                      className="size-16 rounded-xl object-cover"
                      // biome-ignore lint/suspicious/noArrayIndexKey: preview order is the send order
                      data-index={index}
                    />
                  ))}
                </div>
              ) : null}
              {otherFiles.length > 0 ? (
                <div data-sent-files="" className="flex flex-wrap gap-1">
                  {otherFiles.map((file) => (
                    <span
                      key={file.id}
                      // off-scale: file chip in a pending message.
                      className="max-w-[240px] truncate rounded-xl bg-chat-user/85 px-2.5 py-1 text-[12px] text-chat-user-foreground"
                    >
                      {file.name}
                    </span>
                  ))}
                </div>
              ) : null}
              {item.text ? (
                // The same bubble as the stored message, so the hand-over does not show.
                <div
                  data-sent-bubble
                  className="max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl bg-chat-user px-4 py-2.5 text-body-lg text-chat-user-foreground"
                  dir="auto"
                >
                  {item.text}
                </div>
              ) : null}
            </div>
            <Meter
              fraction={waiting && item.loaded === 0 ? 0 : item.fraction}
              bps={item.state === "uploading" ? item.bps : 0}
              label={label(item, state.online)}
              onLabelClick={
                item.state === "failed" && isModelRequiredSendError(item.error)
                  ? onConnectModel
                  : undefined
              }
              onCancel={() => void sendQueue.cancel(item.clientNonce)}
            />
            {item.state === "confirm" ? (
              <button
                type="button"
                // off-scale: inline action under a pending bubble.
                className="text-[11px] text-foreground/80 underline"
                onClick={() => void sendQueue.sendAsFile(item.clientNonce)}
              >
                Send as file
              </button>
            ) : null}
            {item.state === "failed" ||
            (item.state === "pending" && item.retryAt && state.online) ? (
              <button
                type="button"
                // off-scale: inline action under a pending bubble.
                className="text-[11px] text-foreground/80 underline"
                onClick={() => void sendQueue.retry(item.clientNonce)}
              >
                Retry
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
