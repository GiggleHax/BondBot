import { afterwards, canPlay, fadeIn, play, riseIn } from "./quiet-motion";

const FLIGHT_MS = 320;

const composerOf = (from: Element) => {
  for (let at = from.parentElement; at; at = at.parentElement) {
    const input = at.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]');
    if (input) return { input, home: at };
  }
  return null;
};

/**
 * A sent message leaves the message box and becomes its bubble, while the chat above glides up to
 * make room. `row` is the message as it already stands at the end of the chat.
 */
export function liftSentMessage(row: HTMLElement): void {
  if (!canPlay()) return;
  const chat = row.closest<HTMLElement>('[data-testid="transcript"]');
  const bubble = row.querySelector<HTMLElement>("[data-sent-bubble]");
  if (!chat) return;
  glideUp(chat, row);
  const composer = composerOf(chat);
  const view = chat.getBoundingClientRect();
  const to = bubble?.getBoundingClientRect();
  // A long message, or one with only files, has no line of text to lift.
  if (!bubble || !to || !composer || to.height > view.height / 2) {
    riseIn(row, 12);
    return;
  }
  const style = getComputedStyle(bubble);

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.motionGhost = "send";
  // Above the chat and the message box, so neither clips the flight.
  Object.assign(layer.style, {
    position: "absolute",
    left: "0px",
    top: "0px",
    zIndex: "31",
    pointerEvents: "none",
  });
  const flying = bubble.cloneNode(true) as HTMLElement;
  flying.removeAttribute("data-sent-bubble");
  Object.assign(flying.style, {
    boxSizing: "border-box",
    width: `${to.width + 0.5}px`,
    height: `${to.height}px`,
    maxWidth: "none",
    background: "none",
    color: style.color,
  });
  // The bubble's color fades in behind the text. Not an animated background color: Chromium can
  // crash the whole page over one.
  const fill = document.createElement("div");
  Object.assign(fill.style, {
    position: "absolute",
    inset: "0",
    zIndex: "-1",
    borderRadius: style.borderRadius,
    background: style.background,
  });
  layer.append(fill, flying);
  composer.home.append(layer);
  const origin = layer.getBoundingClientRect();
  const flight = play(fill, [{ opacity: 0 }, { opacity: 1 }], FLIGHT_MS, { fill: "both" });
  if (!flight) {
    layer.remove();
    return;
  }
  // Both ends can move on the way: the box shrinks once its files have left, and a reply pushes
  // the chat up. So each frame is placed between where they stand now.
  const inset = Number.parseFloat(style.paddingLeft);
  const place = (rect: DOMRect) => {
    const left = 1 - (flight.effect?.getComputedTiming().progress ?? 1);
    const from = composer.input.getBoundingClientRect();
    const dx = (from.left - inset - rect.left) * left;
    const dy = (from.top + from.height / 2 - rect.height / 2 - rect.top) * left;
    layer.style.transform = `translate(${rect.left + dx - origin.left}px, ${rect.top + dy - origin.top}px)`;
  };
  place(to);

  // The hint comes back once the words have left the box; cancel immediately if the user starts typing again.
  const inputFade = !composer.input.value ? fadeIn(composer.input, 180, 230) : null;
  if (inputFade) {
    const cancelInputFade = () => {
      inputFade.cancel();
    };
    composer.input.addEventListener("input", cancelInputFade, { once: true });
    afterwards(inputFade, () => composer.input.removeEventListener("input", cancelInputFade));
  }
  fadeRest(row, bubble, 0);

  // The server's copy takes the bubble's place, sometimes a moment after it went and sometimes a
  // moment before, when the two would show at once. The chat can move before the flight lands, too.
  const text = bubble.textContent;
  const older = new Set(chat.querySelectorAll("[data-sent-bubble]"));
  let target = bubble;
  let last = to;
  bubble.style.opacity = "0";
  const follow = () => {
    if (!layer.isConnected) return;
    const stored =
      target === bubble || !target.isConnected
        ? [...chat.querySelectorAll<HTMLElement>("[data-sent-bubble]")].find(
            (other) =>
              !older.has(other) &&
              other.closest("[data-message-id]") !== null &&
              other.textContent === text,
          )
        : undefined;
    if (stored) {
      target = stored;
      target.style.opacity = "0";
      row.style.display = "none";
      const message = target.closest("[data-message-id]");
      if (message) fadeRest(message, target, Number(flight.currentTime ?? 0));
    }
    if (target.isConnected) last = target.getBoundingClientRect();
    place(last);
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  afterwards(flight, () => {
    target.style.opacity = "";
    bubble.style.opacity = "";
    row.style.display = "";
    layer.remove();
  });
}

/** What comes with the text, such as the sender's name, fades in once the chat has made room. */
function fadeRest(row: Element, bubble: HTMLElement, elapsed: number) {
  const label = row.querySelector("[data-sent-label]");
  for (const part of [label, ...row.querySelectorAll("[data-sent-files]")]) {
    if (!part || part.contains(bubble)) continue;
    const fade = fadeIn(part, 200, FLIGHT_MS / 2);
    if (fade) fade.currentTime = elapsed;
  }
}

/** Everything above a new last row starts where it stood before that row pushed it up. */
function glideUp(chat: HTMLElement, row: HTMLElement) {
  const children = [...chat.children];
  const above = children.slice(0, children.indexOf(topChild(chat, row)));
  const last = above.at(-1);
  if (!last) return;
  const overflow = chat.scrollHeight - chat.clientHeight;
  const grew = row.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
  const by = Math.min(grew, overflow);
  if (by < 1) return;
  const view = chat.getBoundingClientRect();
  const seen: Element[] = [];
  for (let i = above.length - 1; i >= 0; i -= 1) {
    const part = above[i]!;
    const rect = part.getBoundingClientRect();
    if (rect.bottom + by <= view.top) break;
    if (rect.top < view.bottom) seen.push(part);
  }
  for (const part of seen)
    play(part, [{ transform: `translateY(${by}px)` }, { transform: "none" }], FLIGHT_MS);
}

function topChild(chat: HTMLElement, row: HTMLElement): Element {
  let at: Element = row;
  while (at.parentElement && at.parentElement !== chat) at = at.parentElement;
  return at;
}
