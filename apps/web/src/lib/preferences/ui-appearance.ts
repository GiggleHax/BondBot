import { bestEffort } from "@rakazo/logging/best-effort";
import type { AppearancePreference, ResolvedAppearance, ThemePalette } from "@rakazo/ui-tokens";
import {
  normalizeAppearancePreference,
  paletteForPreference,
  resolveAppearance,
  UI_APPEARANCE_STORAGE_KEY,
  webTokensForAppearance,
} from "@rakazo/ui-tokens";
import { meltPage } from "../motion/theme-motion";
import { createStoredPreference } from "./stored-preference";

export type { AppearancePreference, ResolvedAppearance };

const THEME_COLOR_META = 'meta[name="theme-color"]';

export const uiAppearancePreference = createStoredPreference({
  key: UI_APPEARANCE_STORAGE_KEY,
  parse: normalizeAppearancePreference,
  serialize: (preference) => preference,
});

export function useUiAppearancePreference(): AppearancePreference {
  return uiAppearancePreference.use();
}

uiAppearancePreference.subscribe(() => applyUiAppearance());

export function readSystemAppearance(
  media: Pick<MediaQueryList, "matches"> | null = typeof window !== "undefined"
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null,
): ResolvedAppearance {
  return media?.matches ? "light" : "dark";
}

export function applyResolvedAppearance(
  appearance: ResolvedAppearance,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
  palette: ThemePalette = "default",
): void {
  if (!root) return;
  root.dataset.theme = appearance;
  if (palette === "default") delete root.dataset.palette;
  else root.dataset.palette = palette;
  root.style.colorScheme = appearance;
  if (typeof document === "undefined") return;
  const meta = document.querySelector(THEME_COLOR_META);
  if (meta) {
    // The applied background, so an instance theme's color reaches the browser chrome too.
    const applied = getComputedStyle(root).getPropertyValue("--background").trim();
    meta.setAttribute("content", applied || webTokensForAppearance(appearance, palette).background);
  }
}

function syncDesktopAppearance(preference: "system" | ResolvedAppearance): void {
  if (typeof window === "undefined") return;
  const set = window.rakazoDesktop?.appearance?.set;
  if (!set) return;
  void bestEffort("sync desktop window appearance", set(preference));
}

export function applyUiAppearance(
  preference: AppearancePreference = uiAppearancePreference.get(),
  system: ResolvedAppearance = readSystemAppearance(),
): ResolvedAppearance {
  const resolved = resolveAppearance(preference, system);
  applyResolvedAppearance(resolved, undefined, paletteForPreference(preference));
  syncDesktopAppearance(resolved);
  return resolved;
}

/** The old colors melt into the chosen ones. */
export function setUiAppearance(preference: AppearancePreference): void {
  if (preference === getUiAppearancePreference()) return;
  meltPage(() => {
    uiAppearancePreference.set(preference);
  });
}

export function getUiAppearancePreference(): AppearancePreference {
  return uiAppearancePreference.get();
}

/** All appearances are dark-based, so OS scheme changes are a no-op. */
export function watchSystemAppearance(
  _onChange?: (system: ResolvedAppearance) => void,
): () => void {
  return () => undefined;
}
