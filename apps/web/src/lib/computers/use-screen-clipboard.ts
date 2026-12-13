import { writeClipboard } from "../copy-text";
import { useEventListener } from "../use-event-listener";

const LIMIT = 1_000_000;

/**
 * A computer screen's frame has no origin, so it may not write the clipboard. It sends what was
 * copied on the computer here instead. Only the frame the person is working in is believed.
 */
export function useScreenClipboard() {
  useEventListener(window, "message", (event) => {
    const frame = document.activeElement;
    if (!(frame instanceof HTMLIFrameElement) || !event.source) return;
    if (frame.contentWindow !== event.source) return;
    const text = (event.data as { rakazoClipboard?: unknown } | null)?.rakazoClipboard;
    if (typeof text === "string" && text && text.length <= LIMIT) void writeClipboard(text);
  });
}
