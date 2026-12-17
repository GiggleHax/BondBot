import { afterwards, canPlay, play } from "./quiet-motion";

const GLIDE_MS = 240;

/** Ends the glide under way, with the highlight where it belongs. */
let arrive: (() => void) | null = null;

const rowOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-roster-row="${CSS.escape(key)}"]`);

/** The open chat's highlight glides from one row of the list to another, behind their text. */
export function glideHighlight(fromKey: string, toKey: string): void {
  if (!canPlay()) {
    arrive?.();
    return;
  }
  const to = rowOf(toKey);
  const list = to?.closest<HTMLElement>("[data-roster-list]");
  if (!to || !list) return;
  const running = list.querySelector<HTMLElement>(":scope > [data-glide]");
  const start = (running ?? rowOf(fromKey))?.getBoundingClientRect();
  arrive?.();
  const end = to.getBoundingClientRect();
  if (!start?.width || !end.width) return;
  const style = getComputedStyle(to);

  const glide = document.createElement("div");
  glide.setAttribute("aria-hidden", "true");
  glide.dataset.glide = "";
  Object.assign(glide.style, {
    position: "absolute",
    left: "0px",
    top: "0px",
    // Behind the rows; the list is a stacking context of its own.
    zIndex: "-1",
    borderRadius: style.borderRadius,
    background: style.backgroundColor,
    pointerEvents: "none",
  });
  list.append(glide);
  const origin = glide.getBoundingClientRect();
  const at = (rect: DOMRect): Keyframe => ({
    transform: `translate(${rect.left - origin.left}px, ${rect.top - origin.top}px)`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  const gliding = play(glide, [at(start), at(end)], GLIDE_MS, { fill: "both" });
  // The row's own highlight waits for the gliding one to arrive.
  // Not an animated background color: Chromium can crash the whole page over one.
  to.style.transition = "none";
  to.style.backgroundColor = "transparent";
  const land = () => {
    if (arrive === land) arrive = null;
    glide.remove();
    to.style.backgroundColor = "";
    // Takes effect before the row's own color transition is back, so it does not fade in.
    void to.offsetWidth;
    to.style.transition = "";
  };
  arrive = land;
  afterwards(gliding, () => {
    if (arrive === land) land();
  });
}
