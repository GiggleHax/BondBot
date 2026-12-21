import { t } from "@lingui/core/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { canPlay } from "../../lib/motion/quiet-motion";
import { useEventListener } from "../../lib/use-event-listener";
import { shouldIgnoreDismissEscape } from "./shell-shortcuts";
import { useBotsSidebarWidth } from "./sidebar/sidebar-layout";

const STORAGE_KEY = "rakazo:right-panel-width";
const MIN_WIDTH = 320;
const DEFAULT_WIDTH = 384;
const MIN_CHAT_WIDTH = 320;
const MD_BREAKPOINT = 768;
const MOBILE_PANEL_MAX_WIDTH = 384; // Matches max-w-[384px] below.
const MAX_VISIBLE_CHAT_WIDTH = 48;
/** How long the panel slides for, as its transition below says. */
const SLIDE_MS = 260;

function maximumWidth(reservedLeadingPx: number, viewportWidth = window.innerWidth) {
  return Math.max(MIN_WIDTH, viewportWidth - reservedLeadingPx - MIN_CHAT_WIDTH);
}

function readPreferredWidth() {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    if (saved >= MIN_WIDTH) return saved;
  } catch {
    /* Storage may be disabled. */
  }
  return DEFAULT_WIDTH;
}

export function ResizableSidePanel({
  open,
  panel,
  children,
  onCoversChat,
  onOverlays,
  onEscape,
}: {
  open: boolean;
  panel: string;
  /** Tells the shell when the open panel covers nearly all of the chat, so it can make the chat inert. */
  onCoversChat?: (covers: boolean) => void;
  /** Tells the shell when the open panel floats over the chat instead of sitting beside it. */
  onOverlays?: (overlays: boolean) => void;
  /** Closes the panel on Escape; left out for panels that may hold unsaved input. */
  onEscape?: () => void;
  children: ReactNode;
}) {
  const reservedLeadingPx = useBotsSidebarWidth();
  const [preferredWidth, setPreferredWidth] = useState(readPreferredWidth);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const maxWidth = maximumWidth(reservedLeadingPx, viewportWidth);
  const overlay = viewportWidth - reservedLeadingPx < MIN_CHAT_WIDTH + MIN_WIDTH;
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLHRElement>(null);
  const reservedLeadingRef = useRef(reservedLeadingPx);
  reservedLeadingRef.current = reservedLeadingPx;
  const drag = useRef<{
    pointerId: number;
    x: number;
    width: number;
    direction: number;
    currentWidth: number;
    pendingX: number | null;
    rafId: number | null;
  } | null>(null);
  const width = Math.max(MIN_WIDTH, Math.min(maxWidth, preferredWidth));

  const persistPreferredWidth = (next: number) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      /* Storage may be disabled. */
    }
  };
  const clampWidth = (next: number) =>
    Math.max(MIN_WIDTH, Math.min(maximumWidth(reservedLeadingRef.current), next));

  const applyLiveWidth = (next: number) => {
    if (panelRef.current) panelRef.current.style.setProperty("--panel-width", `${next}px`);
    if (handleRef.current)
      handleRef.current.setAttribute("aria-valuenow", String(Math.round(next)));
    if (innerRef.current && window.innerWidth >= MD_BREAKPOINT) {
      innerRef.current.style.minWidth = `${next - 1}px`;
    }
  };

  useEffect(
    () => () => {
      if (drag.current?.rafId != null) {
        cancelAnimationFrame(drag.current.rafId);
        drag.current.rafId = null;
      }
    },
    [],
  );

  useEffect(() => {
    setViewportWidth(window.innerWidth);
  }, []);

  const belowMd = viewportWidth < MD_BREAKPOINT;
  const chatWidth = belowMd ? viewportWidth : viewportWidth - reservedLeadingPx;
  const panelWidth = belowMd ? Math.min(viewportWidth, MOBILE_PANEL_MAX_WIDTH) : width;
  // A closing panel keeps what it held until it has slid out.
  const [wasOpen, setWasOpen] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    setLeaving(!open && canPlay());
  }
  useTimeout(() => setLeaving(false), leaving ? SLIDE_MS : null);
  const held = useRef(children);
  useLayoutEffect(() => {
    if (open) held.current = children;
  });
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      return () => {
        // The panel is gone by now, so focus left inside it has fallen back to the page.
        const focused = document.activeElement;
        const target = opener.current;
        opener.current = null;
        if (
          target instanceof HTMLElement &&
          target !== document.body &&
          target.isConnected &&
          (!focused || focused === document.body || panelRef.current?.contains(focused))
        )
          target.focus({ preventScroll: true });
      };
    }
  }, [open]);
  useEventListener(open && onEscape ? document : null, "keydown", (event) => {
    if (!onEscape || shouldIgnoreDismissEscape(event)) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && !panelRef.current?.contains(focused)) {
      const controls = focused.getAttribute("aria-controls");
      if (!controls || !panelRef.current?.contains(document.getElementById(controls))) return;
    }
    event.preventDefault();
    onEscape();
  });
  const covering = open && overlay && chatWidth - panelWidth < MAX_VISIBLE_CHAT_WIDTH;
  useEffect(() => {
    if (!covering) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.closest('[data-space-switch="main"]')) {
      panelRef.current?.focus({ preventScroll: true });
    }
  }, [covering]);
  useEffect(() => {
    onCoversChat?.(covering);
    return () => onCoversChat?.(false);
  }, [covering, onCoversChat]);
  const overlays = open && overlay;
  useEffect(() => {
    onOverlays?.(overlays);
    return () => onOverlays?.(false);
  }, [overlays, onOverlays]);
  useEventListener(window, "resize", () => setViewportWidth(window.innerWidth));

  function finishDrag(clientX?: number) {
    const active = drag.current;
    if (!active) return;
    if (active.rafId !== null) {
      cancelAnimationFrame(active.rafId);
      active.rafId = null;
    }
    const finalX = clientX ?? active.pendingX;
    const finalWidth =
      finalX !== null
        ? clampWidth(active.width + (active.x - finalX) * active.direction)
        : active.currentWidth;
    drag.current = null;
    applyLiveWidth(finalWidth);
    setDragging(false);
    setPreferredWidth(finalWidth);
    persistPreferredWidth(finalWidth);
  }

  function stopDrag(event: PointerEvent<HTMLHRElement>, commitFromEvent: boolean) {
    if (drag.current?.pointerId !== event.pointerId) return;
    finishDrag(commitFromEvent ? event.clientX : undefined);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function setWidthFromUser(next: number, persist = false) {
    const clamped = clampWidth(next);
    setPreferredWidth(clamped);
    if (persist) persistPreferredWidth(clamped);
  }

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      data-testid="side-panel"
      data-panel={panel}
      data-overlay={overlay || undefined}
      style={{ "--panel-width": `${width}px` } as CSSProperties}
      className={`absolute inset-y-0 end-0 z-20 bb-side-panel flex min-h-0 shrink-0 flex-col overflow-hidden focus:outline-none ${overlay ? "md:absolute" : "md:relative"} ${dragging ? "" : "transition-[width] duration-[260ms] ease-[cubic-bezier(.22,1,.36,1)]"} max-w-[384px] md:max-w-none ${open ? "w-full border-s border-sidebar-border md:w-(--panel-width)" : "pointer-events-none w-0"}`}
    >
      {open ? (
        <hr
          ref={handleRef}
          tabIndex={0}
          aria-label={t`Resize panel`}
          aria-orientation="vertical"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={maxWidth}
          aria-valuenow={Math.round(width)}
          className={`absolute inset-y-0 start-0 z-30 m-0 hidden h-full w-2 touch-none cursor-col-resize border-0 bg-transparent hover:bg-sidebar-border focus-visible:bg-sidebar-border focus-visible:outline-none ${overlay ? "" : "md:block"}`}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              width,
              direction: document.documentElement.dir === "rtl" ? -1 : 1,
              currentWidth: width,
              pendingX: null,
              rafId: null,
            };
            setDragging(true);
          }}
          onPointerMove={(event) => {
            const active = drag.current;
            if (!active || active.pointerId !== event.pointerId) return;
            active.pendingX = event.clientX;
            if (active.rafId === null) {
              active.rafId = requestAnimationFrame(() => {
                const current = drag.current;
                if (!current || current.pendingX === null) return;
                current.rafId = null;
                const clamped = clampWidth(
                  current.width + (current.x - current.pendingX) * current.direction,
                );
                current.currentWidth = clamped;
                applyLiveWidth(clamped);
              });
            }
          }}
          onPointerUp={(event) => stopDrag(event, true)}
          onPointerCancel={(event) => stopDrag(event, false)}
          onLostPointerCapture={() => {
            finishDrag();
          }}
          onKeyDown={(event) => {
            const direction = document.documentElement.dir === "rtl" ? -1 : 1;
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              setWidthFromUser(width + (event.key === "ArrowLeft" ? 32 : -32) * direction, true);
            } else if (event.key === "Home") {
              event.preventDefault();
              setWidthFromUser(MIN_WIDTH, true);
            } else if (event.key === "End") {
              event.preventDefault();
              setWidthFromUser(maximumWidth(reservedLeadingPx), true);
            }
          }}
        />
      ) : null}
      {open || leaving ? (
        <div
          ref={innerRef}
          inert={!open}
          className="flex min-h-0 w-full flex-1 flex-col"
          // At its full width, less the border, from the first frame: it slides, it is not squashed.
          style={{ minWidth: panelWidth - 1 }}
        >
          {open ? children : held.current}
        </div>
      ) : null}
    </aside>
  );
}
