import type { RefObject } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { canPlay } from "./quiet-motion";

/** Runs `move` when `value` changes, never for the value something first appeared with. */
export function useOnChange<T>(value: T, move: (was: T) => void): void {
  const last = useRef(value);
  const run = useRef(move);
  run.current = move;
  useLayoutEffect(() => {
    const was = last.current;
    if (Object.is(was, value)) return;
    last.current = value;
    if (canPlay()) run.current(was);
  }, [value]);
}

/**
 * Runs `leave` with the element as it goes, while it is still on the page. `leave` returns the
 * copy it left behind: React also runs this when it only hides something, or checks it in
 * development, and the copy goes again when the element turns out to have stayed.
 */
export function useOnLeave(
  element: RefObject<HTMLElement | null>,
  leave: (element: HTMLElement) => HTMLElement | undefined,
): void {
  const run = useRef(leave);
  const left = useRef<HTMLElement>(undefined);
  useEffect(() => {
    run.current = leave;
  });
  useLayoutEffect(() => {
    left.current?.remove();
    const node = element.current;
    return () => {
      if (node?.isConnected && canPlay()) left.current = run.current(node);
    };
  }, [element]);
}
