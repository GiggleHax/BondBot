import { canPlay, dismissGhost, fadeIn, lifelessCopy, play } from "./quiet-motion";

const CLOSE_MS = 340;
const CLOSE_DELAY_MS = 60;

type Row = { id: string; top: number; copy: HTMLElement };

/** A question card as it stood when its answer was chosen. */
export type OpenQuestion = { height: number; rows: Row[] };

const rowsOf = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>("[data-ask-option]")];
const idOf = (row: HTMLElement) => row.dataset.askOption ?? "";

export function rememberQuestion(card: HTMLElement | null): OpenQuestion | null {
  if (!card || !canPlay()) return null;
  const home = card.getBoundingClientRect();
  return {
    height: card.offsetHeight,
    rows: rowsOf(card).map((row) => {
      const rect = row.getBoundingClientRect();
      const copy = lifelessCopy(row);
      Object.assign(copy.style, {
        left: `${rect.left - home.left}px`,
        top: `${rect.top - home.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
      return { id: idOf(row), top: rect.top - home.top, copy };
    }),
  };
}

/** The other answers fade where they stood while the card closes around the chosen one. */
export function closeQuestion(card: HTMLElement, was: OpenQuestion): void {
  const height = card.offsetHeight;
  const kept = rowsOf(card)[0];
  // An answer that came another way keeps every option on show, so nothing closes.
  if (height >= was.height || !kept) return;
  const top = kept.getBoundingClientRect().top - card.getBoundingClientRect().top;
  for (const row of was.rows) {
    if (row.id === idOf(kept)) continue;
    card.append(row.copy);
    dismissGhost(row.copy, [{ opacity: 1 }, { opacity: 0 }], 140, { easing: "ease-in" });
  }
  play(
    card,
    [
      { height: `${was.height}px`, overflow: "hidden" },
      { height: `${height}px`, overflow: "hidden" },
    ],
    CLOSE_MS,
    { delay: CLOSE_DELAY_MS },
  );
  const by = (was.rows.find((row) => row.id === idOf(kept))?.top ?? top) - top;
  play(kept, [{ transform: `translateY(${by}px)` }, { transform: "none" }], CLOSE_MS, {
    delay: CLOSE_DELAY_MS,
  });
  fadeIn(kept.querySelector("[aria-hidden]"), 180);
}
