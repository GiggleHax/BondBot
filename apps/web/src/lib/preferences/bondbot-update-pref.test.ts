// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

it("treats a browser's first visit as already up to date", async () => {
  const pref = await import("./bondbot-update-pref");
  pref.recordFirstVisitVersion("1.2.0");
  localStorage.setItem("rakazo.theme", "dark");
  expect(
    pref.evaluateVersionChannel({
      current: "1.2.0",
      lastSeen: pref.bondbotLastSeenVersionPreference.get(),
      pendingFrom: null,
      hasPriorState: pref.hasPriorBondbotLocalState(),
    }),
  ).toEqual({ action: "none" });
});

it("still shows release notes to a browser that used an older build", async () => {
  localStorage.setItem("rakazo.theme", "dark");
  const pref = await import("./bondbot-update-pref");
  pref.recordFirstVisitVersion("1.2.0");
  expect(pref.bondbotLastSeenVersionPreference.get()).toBeNull();
});
