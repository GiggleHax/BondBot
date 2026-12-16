import { flushSync } from "react-dom";

const MELTING_CLASS = "rk-theme-melting";
let melting = 0;

/**
 * Crossfades the whole page from how it looks to how `change` leaves it (timing in styles.css).
 * Browsers without view transitions change at once.
 */
export function meltPage(change: () => void): void {
  if (typeof document.startViewTransition !== "function") {
    change();
    return;
  }
  const root = document.documentElement;
  melting += 1;
  root.classList.add(MELTING_CLASS);
  const release = () => {
    melting = Math.max(0, melting - 1);
    if (melting === 0) root.classList.remove(MELTING_CLASS);
  };
  let transition: ViewTransition;
  try {
    transition = document.startViewTransition(() => flushSync(change));
  } catch {
    release();
    change();
    return;
  }
  // A newer change, or a hidden tab, skips the fade; the change itself still happens.
  void Promise.allSettled([transition.ready, transition.finished]).then(release);
}
