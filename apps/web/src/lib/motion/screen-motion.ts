import { afterwards, canPlay, fadeIn, play } from "./quiet-motion";

/**
 * The full screen grows out of the small preview it was opened from, and shrinks back into it.
 * A full screen marks its parts: `data-screen-full` the whole, `data-screen-backdrop` what hides
 * the app, `data-screen-bar` its controls, `data-screen-box` the picture.
 */

const GROW_MS = 340;
const SHRINK_MS = 300;

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

let preview: { box: Box; window: string } | null = null;

const windowSize = () => `${window.innerWidth}x${window.innerHeight}`;

/** Notes where the small preview stands. Call it before the full screen takes its place. */
export function rememberPreview(target?: HTMLElement | null): void {
  const candidates = target
    ? [target]
    : [...document.querySelectorAll<HTMLElement>("[data-screen-preview]")];
  const box = candidates
    .map((element) => element.getBoundingClientRect())
    .find(
      (rect) =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight &&
        rect.right > 0 &&
        rect.left < window.innerWidth,
    );
  preview = box ? { box, window: windowSize() } : null;
}

/** The picture drawn small: over the preview, or a little smaller in place when there is none. */
function small(box: HTMLElement): Keyframe {
  const full = box.getBoundingClientRect();
  if (!preview || preview.window !== windowSize() || !full.width)
    return { transform: "scale(.94)", clipPath: "inset(0px)" };
  const from = preview.box;
  const scale = from.width / full.width;
  // The same screen fits both widths, so only the empty room above and below it is cut.
  const cut = Math.max(0, (full.height - from.height / scale) / 2);
  const dx = from.left + from.width / 2 - (full.left + full.width / 2);
  const dy = from.top + from.height / 2 - (full.top + full.height / 2);
  return {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    clipPath: `inset(${cut}px 0px)`,
  };
}

/** Stops what still plays on the picture, so it can be measured; returns how it looked. */
function halt(box: HTMLElement): Keyframe {
  const { transform, clipPath, opacity } = getComputedStyle(box);
  for (const animation of box.getAnimations()) animation.cancel();
  return { transform, clipPath: clipPath === "none" ? "inset(0px)" : clipPath, opacity };
}

const FULL: Keyframe = { transform: "none", clipPath: "inset(0px)" };

export function growScreen(screen: HTMLElement | null): void {
  if (screen) delete screen.dataset.leaving;
  const box = screen?.querySelector<HTMLElement>("[data-screen-box]");
  if (!screen || !box || !canPlay()) return;
  halt(box);
  const start = small(box);
  play(box, [preview ? start : { ...start, opacity: 0 }, { ...FULL, opacity: 1 }], GROW_MS);
  fadeIn(screen.querySelector("[data-screen-backdrop]"), 220);
  fadeIn(screen.querySelector("[data-screen-bar]"), 200, 100);
}

/** Shrinks the open full screen, then runs `close`; with nothing to play it closes at once. */
export function shrinkScreen(close: () => void): void {
  const screen = document.querySelector<HTMLElement>("[data-screen-full]");
  const box = screen?.querySelector<HTMLElement>("[data-screen-box]");
  if (!screen || !box || !canPlay()) {
    close();
    return;
  }
  if (screen.dataset.leaving !== undefined) return;
  screen.dataset.leaving = "";
  const out = { fill: "both", easing: "ease-in" } as const;
  play(screen.querySelector("[data-screen-bar]"), [{ opacity: 1 }, { opacity: 0 }], 120, out);
  play(screen.querySelector("[data-screen-backdrop]"), [{ opacity: 1 }, { opacity: 0 }], 240, {
    ...out,
    delay: 40,
    easing: "ease-out",
  });
  const now = halt(box);
  const end = small(box);
  afterwards(
    play(box, [now, preview ? { ...end, opacity: 1 } : { ...end, opacity: 0 }], SHRINK_MS, {
      fill: "both",
    }),
    () => {
      delete screen.dataset.leaving;
      preview = null;
      // Something else may have closed it, and opened another, meanwhile.
      if (screen.isConnected) close();
    },
  );
}
