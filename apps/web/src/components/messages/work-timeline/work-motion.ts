/**
 * The hand-off from working to the reply. The chat is laid out in its final state at once, so
 * scrolling stays right; then everything slides there from where it was, each step's dot flies
 * into the "Done" line, and the reply's lines rise in.
 *
 * Plays even with reduced motion: the owner asked for this hand-off to always animate.
 */

import { canPlay, lifelessCopy } from "../../../lib/motion/quiet-motion";

const SETTLE = "cubic-bezier(.22,1,.36,1)";
const FLY = "cubic-bezier(.45,.05,.2,1)";
const SLIDE_MS = 380;
const ROW_MS = 190;
const DOT_MS = 330;
/** All the steps together leave within this, however many there are. */
const STAGGER_TOTAL_MS = 300;
const MAX_LINES = 16;

type Leaving = { node: HTMLElement; rect: DOMRect; scrolled: number[] };
type LeavingDot = { rect: DOMRect; color: string; kind: string };

export type FoldStart = {
  /** Where the timeline itself stood; its steps and dots are placed from there. */
  root: DOMRect;
  tops: Map<Element, number>;
  rows: Leaving[];
  dots: LeavingDot[];
};

const transcriptOf = (root: Element) => root.closest<HTMLElement>('[data-testid="transcript"]');

/** What slides: the chat's other messages, and each part of this one. */
function slidingParts(root: Element, transcript: HTMLElement): Element[] {
  const row = root.closest("[data-message-id]");
  const frame = root.closest('[data-testid="message-bubble-frame"]');
  return [...[...transcript.children].filter((child) => child !== row), ...(frame?.children ?? [])];
}

/** Scroll positions are not part of a clone, so they are carried over for scrollable descendants. */
const SCROLLABLE_DESCENDANTS =
  '[data-testid="tool-step-command"], [data-chat-part-body], .rk-scroll';
const scrollTops = (node: Element) =>
  [...node.querySelectorAll(SCROLLABLE_DESCENDANTS)].map((el) => el.scrollTop);

const onScreen = (rect: DOMRect, view: DOMRect) => rect.bottom > view.top && rect.top < view.bottom;

/** Drops the steps of a fold that is still playing. */
export function clearFold(root: HTMLElement): void {
  root.querySelector(":scope > [data-fold-layer]")?.remove();
}

/** Where everything stands just before the steps fold. */
export function captureFold(root: HTMLElement): FoldStart | null {
  if (!canPlay()) return null;
  const transcript = transcriptOf(root);
  if (!transcript || typeof root.animate !== "function") return null;
  clearFold(root);
  const view = transcript.getBoundingClientRect();
  const rows: Leaving[] = [];
  const dots: LeavingDot[] = [];
  for (const row of root.querySelectorAll<HTMLElement>("[data-work-row]:not([aria-hidden])")) {
    const rect = row.getBoundingClientRect();
    if (!onScreen(rect, view)) continue;
    rows.push({ node: lifelessCopy(row), rect, scrolled: scrollTops(row) });
    const dot = row.querySelector<HTMLElement>("[data-work-dot]");
    if (dot)
      dots.push({
        rect: dot.getBoundingClientRect(),
        color: getComputedStyle(dot).backgroundColor,
        kind: dot.dataset.workDot ?? "",
      });
  }
  const tops = new Map<Element, number>();
  // Measure only elements near or inside the viewport so long chats do not thrash hundreds of rows.
  const margin = view.height;
  for (const part of slidingParts(root, transcript)) {
    const rect = part.getBoundingClientRect();
    if (rect.bottom < view.top - margin || rect.top > view.bottom + margin) continue;
    tops.set(part, rect.top);
  }
  return {
    root: root.getBoundingClientRect(),
    tops,
    rows,
    dots,
  };
}

/** Plays the fold from `start` to how the chat stands now. `fly` sends the dots to the new line. */
export function playFold(root: HTMLElement, start: FoldStart, fly: boolean): void {
  const transcript = transcriptOf(root);
  if (!transcript) return;
  // Read every final place before anything moves.
  const view = transcript.getBoundingClientRect();
  const rootRect = root.getBoundingClientRect();
  const slides = slidingParts(root, transcript).flatMap((part) => {
    const was = start.tops.get(part);
    const rect = part.getBoundingClientRect();
    const by = was === undefined ? 0 : was - rect.top;
    const seen =
      onScreen(rect, view) || (rect.bottom + by > view.top && rect.top + by < view.bottom);
    if (Math.abs(by) < 1 || !seen) return [];
    return [{ part, by: Math.max(-view.height, Math.min(view.height, by)) }];
  });
  const targets = new Map(
    [...root.querySelectorAll<HTMLElement>("[data-work-target]")].map((dot) => [
      dot.dataset.workTarget ?? "",
      { dot, rect: dot.getBoundingClientRect() },
    ]),
  );

  for (const { part, by } of slides)
    part.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], {
      duration: SLIDE_MS,
      easing: SETTLE,
    });

  // In the timeline itself, so all of it moves along when the chat scrolls or the reply grows.
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.foldLayer = "";
  Object.assign(layer.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
    zIndex: "10",
  });
  const place = (node: HTMLElement, rect: DOMRect) => {
    Object.assign(node.style, {
      position: "absolute",
      margin: "0",
      listStyle: "none",
      left: `${rect.left - start.root.left}px`,
      top: `${rect.top - start.root.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    layer.append(node);
  };
  root.append(layer);

  const running: Animation[] = [];
  const count = start.rows.length;
  const rowGap = Math.min(22, STAGGER_TOTAL_MS / Math.max(1, count));
  start.rows.forEach(({ node, rect, scrolled }, index) => {
    place(node, rect);
    [...node.querySelectorAll(SCROLLABLE_DESCENDANTS)].forEach((el, at) => {
      if (scrolled[at]) el.scrollTop = scrolled[at];
    });
    const dot = fly ? node.querySelector<HTMLElement>("[data-work-dot]") : null;
    if (dot) dot.style.visibility = "hidden";
    running.push(
      node.animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "translateY(-12px)" },
        ],
        { duration: ROW_MS, delay: (count - 1 - index) * rowGap, easing: "ease-in", fill: "both" },
      ),
    );
  });

  if (fly) {
    const landed = new Map<string, number>();
    const dotGap = Math.min(32, STAGGER_TOTAL_MS / Math.max(1, start.dots.length));
    start.dots.forEach(({ rect, color, kind }, index) => {
      const target = targets.get(kind) ?? targets.values().next().value;
      if (!target) return;
      const dot = document.createElement("div");
      Object.assign(dot.style, { borderRadius: "999px", background: color });
      place(dot, rect);
      const dx = target.rect.left - rootRect.left - (rect.left - start.root.left);
      const dy = target.rect.top - rootRect.top - (rect.top - start.root.top);
      const delay = index * dotGap;
      if (!landed.has(kind)) landed.set(kind, delay + DOT_MS);
      running.push(
        dot.animate(
          [
            { transform: "none" },
            {
              transform: `translate(${dx * 0.35 - 14}px, ${dy * 0.55}px) scale(1.25)`,
              offset: 0.5,
            },
            { transform: `translate(${dx}px, ${dy}px)` },
          ],
          { duration: DOT_MS, delay, easing: FLY, fill: "both" },
        ),
      );
    });
    for (const [kind, { dot }] of targets)
      dot.animate(
        [
          { opacity: 0, transform: "scale(.4)" },
          { opacity: 1, transform: "scale(1.35)", offset: 0.45 },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 200,
          delay: Math.max(0, (landed.get(kind) ?? DOT_MS) - 40),
          easing: "ease-out",
          fill: "backwards",
        },
      );
    root
      .querySelector("[data-work-label]")
      ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 80, fill: "backwards" });
  }
  void Promise.allSettled(running.map((animation) => animation.finished)).then(() =>
    layer.remove(),
  );
}

/** The reply fades in and its lines rise one after another. */
export function revealReply(reply: HTMLElement, delay: number): void {
  if (typeof reply.animate !== "function") return;
  reply.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay, fill: "backwards" });
  const lines = [
    ...reply.querySelectorAll<HTMLElement>("p, li, h1, h2, h3, h4, h5, h6, pre, table"),
  ]
    .filter((line) => !line.parentElement?.closest("li, pre, table"))
    .slice(0, MAX_LINES);
  const gap = Math.min(42, STAGGER_TOTAL_MS / Math.max(1, lines.length));
  lines.forEach((line, index) => {
    line.animate(
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 270, delay: delay + 20 + index * gap, easing: SETTLE, fill: "backwards" },
    );
  });
}
