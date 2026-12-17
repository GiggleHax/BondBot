type Tick = (now: number) => void;

const ticks = new Set<Tick>();
let frame = 0;
let listening = false;

function isVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function run(now: number) {
  frame = 0;
  if (!isVisible() || ticks.size === 0) return;
  for (const tick of ticks) tick(now);
  if (ticks.size > 0 && isVisible()) frame = requestAnimationFrame(run);
}

function syncLoop() {
  if (ticks.size === 0 || !isVisible()) {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    return;
  }
  if (!frame) frame = requestAnimationFrame(run);
}

function attachVisibility() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", syncLoop);
}

function detachVisibility() {
  if (!listening || typeof document === "undefined") return;
  listening = false;
  document.removeEventListener("visibilitychange", syncLoop);
}

/** One animation frame loop shared by every backdrop on the page; it runs only while one listens and the tab is visible. */
export function onBackdropTick(tick: Tick): () => void {
  ticks.add(tick);
  attachVisibility();
  syncLoop();
  return () => {
    ticks.delete(tick);
    if (ticks.size === 0) {
      detachVisibility();
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }
  };
}
