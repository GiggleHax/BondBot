// Local addition (BondBot, 2026-11-21): the live screen docked above the chat, with a draggable
// divider, a full screen view and a way to close it. Phone only until 2026-11-28, now every width.

import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { Bot, ComputerReleaseReason, ComputerStatus } from "@rakazo/contracts";
import { computerPreviewPlaceholder } from "@rakazo/i18n/computer-preview";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button } from "@rakazo/ui-web";
import { useIsMobile } from "@rakazo/ui-web/hooks/use-mobile";
import { Maximize2, MessageSquare, RefreshCw, X } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ScreenFpsBadge, useScreenFps } from "../../components/computers/ScreenFpsBadge";
import { ScreenBackdrop } from "../../components/screen-backdrop/ScreenBackdrop";
import { screenFrames, screenIframeSandbox } from "../../lib/computers/computer-screen";
import { growScreen, rememberPreview, shrinkScreen } from "../../lib/motion/screen-motion";
import {
  clampDockHeight,
  defaultDockHeight,
  screenDockHeightPreference,
} from "../../lib/screen-dock";
import { useBackLayer } from "../../lib/use-back-layer";
import { useEventListener } from "../../lib/use-event-listener";
import { resolveOwnedComputerScreen } from "./computers/computer-view";

/** The floating header's height, so the docked screen starts just under it. */
const HEADER_OFFSET = 66;
const DIVIDER_HEIGHT = 24;
const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;

function useViewportHeight(): number {
  const read = () => window.visualViewport?.height ?? window.innerHeight;
  const [height, setHeight] = useState(read);
  const rafIdRef = useRef<number | null>(null);
  const scheduleUpdate = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      setHeight(read());
    });
  }, []);
  useEffect(
    () => () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    },
    [],
  );
  useEventListener(window, "resize", scheduleUpdate);
  useEventListener(window.visualViewport, "resize", scheduleUpdate);
  return height;
}

export function DockedScreen({
  bot,
  computer,
  embeddedScreenUrl,
  screenBotId,
  screenFrameKey,
  heldScreen,
  screenFrameRef,
  onScreenFrameLoad,
  computerScreenError,
  computerBooting,
  booting,
  onWake,
  onRefresh,
  hasControl = false,
  onTakeControl,
  onRelease,
  onOpenFullWindow,
  onClose,
  working = false,
}: {
  bot: Bot;
  computer: ComputerStatus | null;
  /** The bot is running a task, which livens the backdrop around the screen. */
  working?: boolean;
  embeddedScreenUrl: string | null;
  screenBotId?: string | null;
  screenFrameKey?: string;
  heldScreen?: { url: string; key: string } | null;
  /** Left out while another frame (the bot panel) owns the screen's state reports. */
  screenFrameRef?: (frame: HTMLIFrameElement | null) => void;
  onScreenFrameLoad?: () => void;
  computerScreenError: ReactNode;
  computerBooting: ReactNode;
  booting: boolean;
  onWake: () => void;
  /** One press brings the screen back where it is: wakes a stopped computer, reconnects a running one. */
  onRefresh?: () => Promise<void> | void;
  /** True while this person holds control of the screen: it then takes taps, drags and keys itself. */
  hasControl?: boolean;
  /** Takes control; resolves true when it is granted. */
  onTakeControl?: () => Promise<boolean> | boolean;
  /** Hands control back (optionally answering a bot's takeover request). */
  onRelease?: (reason?: ComputerReleaseReason) => Promise<void> | void;
  /** On a wide window Full screen opens the full window, which has the screen's other controls. */
  onOpenFullWindow?: () => void;
  onClose: () => void;
}) {
  const viewport = useViewportHeight();
  const phone = useIsMobile();
  const [chosen, setChosen] = useState(() => screenDockHeightPreference.get());
  const [full, setFull] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    if (refreshing || !onRefresh) return;
    setRefreshing(true);
    void bestEffort(
      "dockedScreen.refresh",
      Promise.resolve(onRefresh()).finally(() => setRefreshing(false)),
    );
  };
  // A refresh that never answers gives the button back.
  useTimeout(() => setRefreshing(false), refreshing ? 6000 : null);
  const drag = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    pendingY: number | null;
    rafId: number | null;
  } | null>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  useEffect(
    () => () => {
      if (drag.current?.rafId != null) {
        cancelAnimationFrame(drag.current.rafId);
        drag.current.rafId = null;
      }
    },
    [],
  );
  // The Back gesture leaves full screen first.
  const leaveFull = () => shrinkScreen(() => setFull(false));
  useBackLayer(full, leaveFull);
  const fullScreen = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (full) growScreen(fullScreen.current);
  }, [full]);
  const height = clampDockHeight(chosen || defaultDockHeight(viewport, phone), viewport);
  // The newest height, so letting go saves what the last drag step set even before it has rendered.
  const latest = useRef(height);
  latest.current = height;
  const owned = resolveOwnedComputerScreen(
    bot.id,
    computer,
    embeddedScreenUrl,
    screenBotId,
    heldScreen,
  );
  const showing =
    owned.computer?.state === "running" && owned.embeddedScreenUrl && !computerScreenError;
  const asleep =
    !showing &&
    !booting &&
    !computerBooting &&
    !computerScreenError &&
    (!owned.computer || owned.computer.state === "stopped" || owned.computer.state === "suspended");

  // Local change (BondBot, 2026-11-23): no Take control button. A tap on the screen, or opening it full
  // screen, takes control; a bot that is working on it is asked about first.
  const takeoverRequested = Boolean(owned.computer?.takeoverRequested);
  const controlling = Boolean(hasControl && showing);
  const [taking, setTaking] = useState(false);
  const takingRef = useRef(false);
  const [releasing, setReleasing] = useState(false);
  const [confirmTakeover, setConfirmTakeover] = useState(false);
  // When the last single tap landed; it takes control once no second tap (zoom) follows.
  const [pendingTap, setPendingTap] = useState<number | null>(null);
  const takeControl = useCallback(
    async (expandOnPhone = false) => {
      if (!onTakeControl || takingRef.current) return;
      takingRef.current = true;
      setConfirmTakeover(false);
      setTaking(true);
      try {
        const granted = await bestEffort(
          "dockedScreen.takeControl",
          Promise.resolve(onTakeControl()).then((ok) => ok !== false),
        );
        if (granted && expandOnPhone && phone) {
          rememberPreview();
          setFull(true);
        }
      } finally {
        takingRef.current = false;
        setTaking(false);
      }
    },
    [onTakeControl, phone],
  );
  const requestControl = useCallback(() => {
    if (!onTakeControl || !showing || controlling || takingRef.current) return;
    if (owned.computer?.controlHolder === "bot" && !takeoverRequested) {
      setConfirmTakeover(true);
      return;
    }
    void takeControl(takeoverRequested);
  }, [
    onTakeControl,
    showing,
    controlling,
    owned.computer?.controlHolder,
    takeoverRequested,
    takeControl,
  ]);
  const releaseControl = async (reason?: ComputerReleaseReason) => {
    if (!onRelease || releasing) return;
    setReleasing(true);
    try {
      const ok = await bestEffort(
        "dockedScreen.release",
        Promise.resolve(onRelease(reason)).then(() => true),
      );
      if (ok && reason !== undefined) leaveFull();
    } finally {
      setReleasing(false);
    }
  };
  const requestControlRef = useRef(requestControl);
  requestControlRef.current = requestControl;
  useTimeout(
    () => {
      setPendingTap(null);
      requestControlRef.current();
    },
    pendingTap === null ? null : 340,
    pendingTap,
  );
  // A new bot, lost screen, or taking control drops a pending tap or confirm.
  useEffect(() => {
    setPendingTap(null);
    setConfirmTakeover(false);
  }, [bot.id, showing, controlling]);

  const finishDividerDrag = (clientY?: number) => {
    const active = drag.current;
    if (!active) return;
    if (active.rafId !== null) {
      cancelAnimationFrame(active.rafId);
      active.rafId = null;
    }
    const finalY = clientY ?? active.pendingY;
    const finalHeight =
      finalY !== null
        ? clampDockHeight(active.startHeight + (finalY - active.startY), viewportRef.current)
        : latest.current;
    drag.current = null;
    latest.current = finalHeight;
    if (viewRef.current) viewRef.current.style.height = `${finalHeight}px`;
    if (dividerRef.current) {
      dividerRef.current.setAttribute("aria-valuenow", String(Math.round(finalHeight)));
    }
    setChosen(finalHeight);
    screenDockHeightPreference.set(finalHeight);
  };

  const setHeight = useCallback(
    (next: number) => {
      const clamped = clampDockHeight(next, viewport);
      latest.current = clamped;
      setChosen(clamped);
    },
    [viewport],
  );
  const saveHeight = () => screenDockHeightPreference.set(latest.current);

  // Local addition (BondBot, 2026-11-21): pinch to zoom the screen like a photo, drag to pan, double-tap
  // to zoom in and out. The layer is moved with a CSS transform, so nothing reloads or reconnects.
  const viewRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<HTMLDivElement | null>(null);
  const attachView = useCallback((element: HTMLDivElement | null) => {
    viewRef.current = element;
    setView(element);
  }, []);
  const zoomLayer = useRef<HTMLDivElement>(null);
  const zoom = useRef({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | {
        kind: "pinch";
        dist: number;
        s: number;
        x: number;
        y: number;
        mid: { x: number; y: number };
      }
    | {
        kind: "pan";
        s: number;
        x: number;
        y: number;
        at: { x: number; y: number };
        moved: number;
        t0: number;
      }
    | null
  >(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const applyZoom = useCallback((scale: number, x: number, y: number) => {
    const view = viewRef.current;
    if (!view) return;
    const { width, height } = view.getBoundingClientRect();
    const s = Math.min(MAX_ZOOM, Math.max(1, scale));
    const nx = s <= 1 ? 0 : Math.min(0, Math.max(width - width * s, x));
    const ny = s <= 1 ? 0 : Math.min(0, Math.max(height - height * s, y));
    zoom.current = { s, x: nx, y: ny };
    const layer = zoomLayer.current;
    if (layer) {
      layer.style.transform = s === 1 ? "" : `translate3d(${nx}px, ${ny}px, 0) scale(${s})`;
      layer.dataset.zoom = s.toFixed(2);
    }
    setZoomed((was) => (was === s > 1.01 ? was : s > 1.01));
  }, []);
  const local = (clientX: number, clientY: number) => {
    const rect = viewRef.current?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  };
  /** Starts (or restarts, when a finger is added or lifted) the gesture from where the zoom is now. */
  const beginGesture = () => {
    const points = [...pointers.current.values()];
    const z = zoom.current;
    if (points.length >= 2) {
      const [a, b] = points as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = {
        kind: "pinch",
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        s: z.s,
        x: z.x,
        y: z.y,
        mid: local((a.x + b.x) / 2, (a.y + b.y) / 2),
      };
    } else if (points.length === 1) {
      const [a] = points as [{ x: number; y: number }];
      gesture.current = {
        kind: "pan",
        s: z.s,
        x: z.x,
        y: z.y,
        at: { ...a },
        moved: 0,
        t0: performance.now(),
      };
    } else {
      gesture.current = null;
    }
  };
  const onZoomDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (controlling || (event.target as HTMLElement).closest('button, [role="dialog"]')) return;
    if (event.pointerType === "mouse") {
      if (event.button === 0) requestControlRef.current();
      return;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    beginGesture();
  };
  const onZoomMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch") {
      const points = [...pointers.current.values()];
      const [a, b] = points as [{ x: number; y: number }, { x: number; y: number }];
      const now = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      const s = Math.min(
        MAX_ZOOM,
        Math.max(1, (g.s * (Math.hypot(a.x - b.x, a.y - b.y) || 1)) / g.dist),
      );
      // The point of the screen that was under the fingers stays under them.
      const px = (g.mid.x - g.x) / g.s;
      const py = (g.mid.y - g.y) / g.s;
      applyZoom(s, now.x - px * s, now.y - py * s);
    } else {
      const dx = event.clientX - g.at.x;
      const dy = event.clientY - g.at.y;
      g.moved = Math.max(g.moved, Math.hypot(dx, dy));
      if (zoom.current.s > 1) applyZoom(zoom.current.s, g.x + dx, g.y + dy);
    }
  };
  const onZoomUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const g = gesture.current;
    pointers.current.delete(event.pointerId);
    if (
      g?.kind === "pan" &&
      event.type === "pointerup" &&
      g.moved < 10 &&
      performance.now() - g.t0 < 300
    ) {
      const tap = local(event.clientX, event.clientY);
      const last = lastTap.current;
      const now = performance.now();
      if (last && now - last.t < 320 && Math.hypot(tap.x - last.x, tap.y - last.y) < 30) {
        lastTap.current = null;
        setPendingTap(null);
        if (zoom.current.s > 1.05) applyZoom(1, 0, 0);
        else
          applyZoom(
            DOUBLE_TAP_ZOOM,
            tap.x - tap.x * DOUBLE_TAP_ZOOM,
            tap.y - tap.y * DOUBLE_TAP_ZOOM,
          );
      } else {
        lastTap.current = { t: now, x: tap.x, y: tap.y };
        setPendingTap(now);
      }
    }
    if (zoom.current.s < 1.02) applyZoom(1, 0, 0);
    beginGesture();
  };
  const onZoomWheel = (event: WheelEvent) => {
    if (!showing) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const tap = local(event.clientX, event.clientY);
      const factor = event.deltaY < 0 ? 1.2 : 1 / 1.2;
      const next = Math.min(MAX_ZOOM, Math.max(1, zoom.current.s * factor));
      const px = (tap.x - zoom.current.x) / zoom.current.s;
      const py = (tap.y - zoom.current.y) / zoom.current.s;
      applyZoom(next, tap.x - px * next, tap.y - py * next);
      return;
    }
    if (zoom.current.s > 1.01) {
      event.preventDefault();
      applyZoom(zoom.current.s, zoom.current.x - event.deltaX, zoom.current.y - event.deltaY);
    }
  };
  // React listens for wheel passively, where preventDefault cannot stop the browser zooming the page.
  useEventListener(view, "wheel", onZoomWheel, { passive: false });
  // A new bot, full screen or not, entering control mode, or a screen that went away starts at 1x again.
  useEffect(() => {
    pointers.current.clear();
    gesture.current = null;
    applyZoom(1, 0, 0);
  }, [bot.id, full, showing, controlling, applyZoom]);

  useEventListener(full ? window : null, "keydown", (event) => {
    if (event.key === "Escape") leaveFull();
  });

  const { fps, ref: trackedFrameRef } = useScreenFps({
    active: Boolean(showing),
    screenUrl: owned.embeddedScreenUrl,
    externalRef: screenFrameRef,
  });

  const screenContent = (
    <>
      {showing ? (
        <ScreenBackdrop botColor={bot.color} computer={owned.computer} working={working} />
      ) : null}
      {showing ? (
        <div
          ref={zoomLayer}
          data-testid="docked-screen-zoom"
          data-zoom="1"
          className="absolute inset-0 origin-top-left"
        >
          {screenFrames(screenFrameKey, owned.embeddedScreenUrl as string, owned.heldScreen).map(
            (frame) => (
              <iframe
                key={frame.key}
                title={frame.held ? undefined : "Bot screen"}
                aria-hidden={frame.held || undefined}
                tabIndex={frame.held ? -1 : undefined}
                ref={frame.held ? undefined : trackedFrameRef}
                onLoad={frame.held ? undefined : onScreenFrameLoad}
                src={frame.url}
                sandbox={screenIframeSandbox(frame.url)}
                className={`h-full w-full border-0 [color-scheme:normal] ${frame.held ? "absolute inset-0 z-[2] bg-black" : "relative z-[1] bg-transparent"}`}
                allow="clipboard-read; clipboard-write"
                style={{ pointerEvents: frame.held || !controlling ? "none" : "auto" }}
              />
            ),
          )}
        </div>
      ) : (
        <div className="grid h-full place-items-center px-6 text-center text-body text-white/70">
          <div className="flex flex-col items-center gap-3">
            <span>
              {computerScreenError ??
                computerBooting ??
                computerPreviewPlaceholder(owned.computer?.state, booting)}
            </span>
            {asleep ? (
              <Button size="sm" variant="secondary" onClick={onWake}>
                Wake
              </Button>
            ) : null}
            {!asleep && !computerScreenError && !booting && !computerBooting && onRefresh ? (
              <Button
                size="sm"
                variant="secondary"
                data-testid="docked-screen-refresh-button"
                disabled={refreshing}
                onClick={() => void refresh()}
              >
                Refresh
              </Button>
            ) : null}
          </div>
        </div>
      )}
      {confirmTakeover ? (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black/55 px-4">
          <div
            role="dialog"
            aria-label="Take over from the bot"
            data-testid="docked-screen-takeover"
            className="w-full max-w-[300px] rounded-2xl border border-white/15 bg-neutral-900 p-4 text-white shadow-xl"
          >
            <div className="text-body font-semibold">Bot is working on this screen</div>
            <div className="mt-1 text-body-sm text-white/70">
              Taking over pauses it. It can continue when you release.
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => void takeControl(takeoverRequested)}>
                Take over
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirmTakeover(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );

  const statusControls = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {controlling ? (
        <div
          data-testid="docked-screen-control-tag"
          className="inline-flex flex-wrap items-center gap-2 text-caption font-medium text-foreground"
        >
          <span
            aria-hidden="true"
            className="size-[7px] rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]"
          />
          <span>You&apos;re in control</span>
          {onRelease && takeoverRequested ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-testid="docked-screen-skip"
                disabled={releasing}
                onClick={() => void releaseControl("skipped")}
              >
                Skip
              </Button>
              <Button
                type="button"
                size="xs"
                data-testid="docked-screen-done"
                disabled={releasing}
                onClick={() => void releaseControl("done")}
              >
                I’m done
              </Button>
            </>
          ) : onRelease ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="docked-screen-release"
              disabled={releasing}
              onClick={() => void releaseControl()}
            >
              Release
            </Button>
          ) : null}
        </div>
      ) : taking ? (
        <span className="text-caption font-medium text-muted-foreground">Taking control…</span>
      ) : showing && !confirmTakeover && onTakeControl ? (
        <div data-testid="docked-screen-control-hint">
          {takeoverRequested ? (
            <Button
              type="button"
              size="xs"
              data-testid="docked-screen-takeover-cta"
              onClick={() => void takeControl(true)}
            >
              {phone ? "Solve in fullscreen" : "Take control"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="docked-screen-take-control"
              onClick={() => requestControlRef.current()}
            >
              {phone ? "Tap" : "Click"} the screen to control
            </Button>
          )}
        </div>
      ) : null}
      {showing ? <ScreenFpsBadge fps={fps} /> : null}
    </div>
  );

  if (full) {
    return (
      <div
        key="full"
        ref={fullScreen}
        data-testid="docked-screen"
        data-screen-full=""
        className="fixed inset-0 z-[80] flex flex-col"
        style={{
          paddingTop: "env(safe-area-inset-top)",
          paddingBottom: "env(safe-area-inset-bottom)",
          paddingLeft: "env(safe-area-inset-left)",
          paddingRight: "env(safe-area-inset-right)",
        }}
      >
        <div data-screen-backdrop="" className="absolute inset-0 -z-10 bg-background" />
        <div
          data-screen-bar=""
          className="flex items-center justify-between gap-2 border-b border-border px-3 py-2"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="docked-screen-chat"
              onClick={leaveFull}
            >
              <MessageSquare className="size-4" aria-hidden="true" />
              Chat
            </Button>
            {statusControls}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {zoomed ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Reset zoom"
                data-testid="docked-screen-zoom-reset"
                onClick={() => applyZoom(1, 0, 0)}
              >
                1×
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-9 md:size-7"
              aria-label="Close screen"
              data-testid="docked-screen-close"
              onClick={onClose}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div
          ref={attachView}
          data-testid="docked-screen-view"
          data-full=""
          data-screen-box=""
          data-control-ring={controlling ? "" : undefined}
          onPointerDown={onZoomDown}
          onPointerMove={onZoomMove}
          onPointerUp={onZoomUp}
          onPointerCancel={onZoomUp}
          className={`relative min-h-0 flex-1 overflow-hidden bg-black ${
            controlling ? "border-2 border-emerald-400/80" : ""
          }`}
          style={{ touchAction: "none" }}
        >
          {screenContent}
        </div>
      </div>
    );
  }

  return (
    <div
      key="docked"
      data-testid="docked-screen"
      className="relative z-[5] flex shrink-0 flex-col bg-background"
      style={{ marginTop: HEADER_OFFSET }}
    >
      <div className="relative mx-2">
        <div
          ref={attachView}
          data-testid="docked-screen-view"
          data-screen-preview=""
          onPointerDown={onZoomDown}
          onPointerMove={onZoomMove}
          onPointerUp={onZoomUp}
          onPointerCancel={onZoomUp}
          className="relative overflow-hidden rounded-xl bg-black"
          style={{ touchAction: "none", height }}
        >
          {screenContent}
        </div>
        {controlling ? (
          <div
            aria-hidden="true"
            data-testid="docked-screen-control-ring"
            className="pointer-events-none absolute -inset-[2px] rounded-[14px] ring-2 ring-emerald-400/80"
          />
        ) : null}
      </div>
      <div className="mx-2 mt-1.5 flex flex-wrap items-center justify-between gap-2">
        {statusControls}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {zoomed ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label="Reset zoom"
              data-testid="docked-screen-zoom-reset"
              onClick={() => applyZoom(1, 0, 0)}
            >
              1×
            </Button>
          ) : null}
          {onRefresh ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-9 md:size-6"
              aria-label="Refresh screen"
              data-testid="docked-screen-refresh"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw
                className={`size-4 md:size-3.5${refreshing ? " animate-spin motion-reduce:animate-none" : ""}`}
                aria-hidden="true"
              />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-9 md:size-6"
            aria-label="Full screen"
            data-testid="docked-screen-full"
            onClick={() => {
              if (!phone && onOpenFullWindow) return onOpenFullWindow();
              if (!showing) return;
              rememberPreview();
              setFull(true);
              requestControl();
            }}
          >
            <Maximize2 className="size-4 md:size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-9 md:size-6"
            aria-label="Close screen"
            data-testid="docked-screen-close"
            onClick={onClose}
          >
            <X className="size-4 md:size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable divider is a custom separator. */}
      <div
        ref={dividerRef}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize screen"
        aria-valuemin={0}
        aria-valuenow={height}
        tabIndex={0}
        data-testid="docked-screen-divider"
        className="flex cursor-row-resize items-center justify-center [touch-action:none]"
        style={{ height: DIVIDER_HEIGHT }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            startHeight: height,
            pendingY: null,
            rafId: null,
          };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          active.pendingY = event.clientY;
          if (active.rafId === null) {
            active.rafId = requestAnimationFrame(() => {
              const current = drag.current;
              if (!current || current.pendingY === null) return;
              current.rafId = null;
              const clamped = clampDockHeight(
                current.startHeight + (current.pendingY - current.startY),
                viewportRef.current,
              );
              latest.current = clamped;
              if (viewRef.current) viewRef.current.style.height = `${clamped}px`;
              if (dividerRef.current) {
                dividerRef.current.setAttribute("aria-valuenow", String(Math.round(clamped)));
              }
            });
          }
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          finishDividerDrag(event.clientY);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          finishDividerDrag();
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onLostPointerCapture={() => {
          finishDividerDrag();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") setHeight(height - 20);
          else if (event.key === "ArrowDown") setHeight(height + 20);
          else return;
          event.preventDefault();
        }}
        onKeyUp={saveHeight}
      >
        <span aria-hidden="true" className="h-1.5 w-12 rounded-full bg-foreground/25" />
      </div>
    </div>
  );
}
