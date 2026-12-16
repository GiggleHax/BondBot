/**
 * Short moves for moments that used to snap: one thing glides, fades or grows, once, and nothing
 * waits for it. The page is always in its final state first; these only play over it.
 *
 * They play even with reduced motion: the owner asked for them to always animate.
 */

const SETTLE = "cubic-bezier(.22,1,.36,1)";

type Options = { delay?: number; easing?: string; fill?: FillMode };

export function canPlay(): boolean {
  return (
    typeof Element !== "undefined" &&
    typeof Element.prototype.animate === "function" &&
    document.visibilityState === "visible"
  );
}

export function play(
  element: Element | null | undefined,
  frames: Keyframe[],
  duration: number,
  { delay = 0, easing = SETTLE, fill = "backwards" }: Options = {},
): Animation | null {
  if (!element || !canPlay()) return null;
  return element.animate(frames, { duration, delay, easing, fill });
}

/** Runs `then` once the animation ends, however it ends. */
export function afterwards(animation: Animation | null, then: () => void): void {
  if (!animation) {
    then();
    return;
  }
  void animation.finished.then(then, then);
}

export const fadeIn = (element: Element | null | undefined, duration = 220, delay = 0) =>
  play(element, [{ opacity: 0 }, { opacity: 1 }], duration, { delay });

export const riseIn = (element: Element | null | undefined, by = 7, duration = 260) =>
  play(
    element,
    [
      { opacity: 0, transform: `translateY(${by}px)` },
      { opacity: 1, transform: "none" },
    ],
    duration,
  );

/** What makes a copy answer to the original's name, or act in its place. */
const IDENTITY = [
  "id",
  "name",
  "for",
  "autofocus",
  "data-testid",
  "data-message-id",
  "data-roster-unread-dot",
  "data-ask-option",
  "data-screen-preview",
  "data-sent-bubble",
];
const EMBEDS = "iframe, video, audio, object, embed, script";

/** A lifeless copy: it looks like the original, but has no name, takes no input and loads nothing. */
export function lifelessCopy(source: HTMLElement): HTMLElement {
  const copy = source.cloneNode(true) as HTMLElement;
  const originals = [source, ...source.querySelectorAll("*")];
  [copy, ...copy.querySelectorAll("*")].forEach((node, index) => {
    for (const attribute of IDENTITY) node.removeAttribute(attribute);
    const original = originals[index];
    // Typed text, form fields and drawings are not part of a clone.
    if (node instanceof HTMLTextAreaElement && original instanceof HTMLTextAreaElement)
      node.value = original.value;
    else if (node instanceof HTMLInputElement && original instanceof HTMLInputElement) {
      node.value = original.value;
      node.checked = original.checked;
    } else if (node instanceof HTMLSelectElement && original instanceof HTMLSelectElement) {
      node.value = original.value;
    }
    if (node instanceof HTMLCanvasElement && original instanceof HTMLCanvasElement) {
      if (original.width && original.height) {
        try {
          node.getContext("2d")?.drawImage(original, 0, 0);
        } catch {
          // Cross-origin tainted canvases cannot be copied into a ghost.
        }
      }
    }
  });
  // A copied frame would load its page again; an empty box keeps its place.
  for (const embed of copy.querySelectorAll(EMBEDS)) {
    const blank = document.createElement("div");
    blank.className = embed.getAttribute("class") ?? "";
    embed.replaceWith(blank);
  }
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  copy.dataset.motionGhost = "";
  Object.assign(copy.style, {
    position: "absolute",
    inset: "auto",
    maxWidth: "none",
    margin: "0",
    pointerEvents: "none",
  });
  return copy;
}

/**
 * Leaves a copy of something in its place, so it can finish its exit after React removed it.
 * `into` must be positioned. Call it while the original is still on the page.
 */
export function leaveGhost(source: HTMLElement, into: HTMLElement): HTMLElement {
  const from = source.getBoundingClientRect();
  const ghost = lifelessCopy(source);
  // Capture scroll positions only on non-embed elements so index alignment survives embed replacement.
  const scrollables = (root: HTMLElement) => [
    root,
    ...[...root.querySelectorAll("*")].filter((el) => !el.closest(EMBEDS)),
  ];
  const scrolled = scrollables(source).map((element) => element.scrollTop);
  Object.assign(ghost.style, {
    left: "0px",
    top: "0px",
    width: `${from.width}px`,
    height: `${from.height}px`,
  });
  into.append(ghost);
  const at = ghost.getBoundingClientRect();
  ghost.style.left = `${from.left - at.left}px`;
  ghost.style.top = `${from.top - at.top}px`;
  scrollables(ghost).forEach((element, index) => {
    if (scrolled[index]) element.scrollTop = scrolled[index];
  });
  return ghost;
}

/** Plays a ghost out and drops it. */
export function dismissGhost(
  ghost: HTMLElement,
  frames: Keyframe[],
  duration: number,
  options: Options = {},
): HTMLElement {
  afterwards(play(ghost, frames, duration, { easing: "ease-out", fill: "both", ...options }), () =>
    ghost.remove(),
  );
  return ghost;
}
