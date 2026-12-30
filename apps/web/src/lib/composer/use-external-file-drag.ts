import { useCallback, useRef } from "react";
import { useEventListener } from "../use-event-listener";
import { isFileDrag } from "./pending-attachments";

/**
 * Distinguishes files dragged in from outside the page from images or links dragged within it.
 * A drag source removed from the DOM mid-drag, or whose dragstart a later listener canceled (so no
 * dragend follows), stops counting as an in-page drag.
 */
export function useExternalFileDrag(onDragEnd?: () => void) {
  const pageDragStart = useRef<DragEvent | null>(null);
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;

  useEventListener(window, "dragstart", (event) => {
    pageDragStart.current = event;
  });

  const endDrag = () => {
    pageDragStart.current = null;
    onDragEndRef.current?.();
  };

  useEventListener(window, "dragend", endDrag);
  useEventListener(window, "drop", endDrag);

  const isExternalFileDrag = useCallback(
    (dataTransfer: Pick<DataTransfer, "types" | "items"> | null) => {
      const start = pageDragStart.current;
      const inPage =
        start &&
        !start.defaultPrevented &&
        start.target instanceof Node &&
        start.target.isConnected;
      return !inPage && isFileDrag(dataTransfer);
    },
    [],
  );

  return { isExternalFileDrag };
}
