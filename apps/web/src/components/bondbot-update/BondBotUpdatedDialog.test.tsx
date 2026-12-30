// @vitest-environment jsdom

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BONDBOT_VERSION } from "../../lib/bondbot-version";
import {
  bondbotLastSeenVersionPreference,
  bondbotPendingUpdateFromPreference,
  desktopLastSeenVersionPreference,
  desktopPendingUpdateFromPreference,
  evaluateVersionChannel,
  mergePostUpdateRanges,
} from "../../lib/preferences/bondbot-update-pref";
import { BondBotUpdatedDialog, resolveUpdatedReleases } from "./BondBotUpdatedDialog";
import { BondBotUpdatedPrompt } from "./BondBotUpdatedPrompt";

describe("BondBotUpdatedDialog", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    bondbotLastSeenVersionPreference.set(null);
    bondbotPendingUpdateFromPreference.set(null);
    desktopLastSeenVersionPreference.set(null);
    desktopPendingUpdateFromPreference.set(null);
  });

  it("evaluates web and desktop version channels accurately", () => {
    expect(
      evaluateVersionChannel({ current: "0.28.2", lastSeen: null, pendingFrom: null }),
    ).toEqual({ action: "sync" });

    expect(
      evaluateVersionChannel({
        current: "0.28.2",
        lastSeen: null,
        pendingFrom: null,
        hasPriorState: true,
      }),
    ).toEqual({ action: "updated", previousVersion: null, currentVersion: "0.28.2" });

    expect(
      evaluateVersionChannel({ current: "0.28.2", lastSeen: "0.28.2", pendingFrom: null }),
    ).toEqual({ action: "none" });

    expect(
      evaluateVersionChannel({ current: "0.28.2", lastSeen: "0.28.0", pendingFrom: null }),
    ).toEqual({ action: "updated", previousVersion: "0.28.0", currentVersion: "0.28.2" });

    expect(
      evaluateVersionChannel({ current: "0.28.3", lastSeen: null, pendingFrom: "0.28.2" }),
    ).toEqual({ action: "updated", previousVersion: "0.28.2", currentVersion: "0.28.3" });

    expect(
      evaluateVersionChannel({ current: "0.28.1", lastSeen: "0.28.2", pendingFrom: null }),
    ).toEqual({ action: "sync" });

    expect(
      mergePostUpdateRanges([
        { action: "updated", previousVersion: "0.28.1", currentVersion: "0.28.2" },
        { action: "updated", previousVersion: "0.28.0", currentVersion: "0.28.3" },
      ]),
    ).toEqual({ previousVersion: "0.28.0", currentVersion: "0.28.3" });
  });

  it("resolves release notes from embedded releases or falls back to remote summary", () => {
    const embedded = [
      { version: "0.28.2", items: ["**VPN prompt**: labels wrap cleanly."] },
      { version: "0.28.1", items: ["**Sidebar**: removed the bell button."] },
    ];
    expect(
      resolveUpdatedReleases({
        previousVersion: "0.28.0",
        currentVersion: "0.28.2",
        embeddedReleases: embedded,
      }),
    ).toEqual(embedded);

    expect(
      resolveUpdatedReleases({
        previousVersion: "0.28.2",
        currentVersion: "0.28.3",
        embeddedReleases: embedded,
        remoteVersion: "0.28.3",
        remoteSummary: "- **New**: faster startup.",
      }),
    ).toEqual([{ version: "0.28.3", items: ["**New**: faster startup."] }]);
  });

  it("renders the updated modal with versions, clean inline text, no close X, and Got it", () => {
    const onDismiss = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <BondBotUpdatedDialog
          open
          releases={[
            {
              version: "0.28.2",
              items: [
                "**VPN prompt**: button text wraps cleanly.",
                "Use `find_tool` or see [the docs](https://example.test).",
              ],
            },
            {
              version: "0.28.1",
              items: ["Bug fixes."],
            },
          ]}
          onDismiss={onDismiss}
        />,
      );
    });

    const dialog = document.querySelector('[data-testid="bondbot-updated-dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("BondBot updated");
    expect(dialog.textContent).toContain("v0.28.2");
    expect(dialog.textContent).toContain("v0.28.1");
    expect(dialog.textContent).toContain("VPN prompt: button text wraps cleanly.");
    expect(dialog.textContent).toContain("Use find_tool or see the docs.");
    expect(dialog.textContent).not.toContain("**");
    expect(dialog.textContent).not.toContain("`");
    expect(dialog.querySelector('[data-slot="dialog-close"]')).toBeNull();

    const button = dialog.querySelector<HTMLButtonElement>(
      '[data-testid="bondbot-updated-got-it"]',
    )!;
    expect(button.textContent).toBe("Got it");
    act(() => {
      button.click();
    });
    expect(onDismiss).toHaveBeenCalledOnce();

    act(() => root.unmount());
  });

  it("stays silent on first load, then shows and acknowledges after an update", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    // First visit with no stored version initializes silently.
    await act(async () => {
      root.render(<BondBotUpdatedPrompt />);
    });
    expect(document.querySelector('[data-testid="bondbot-updated-dialog"]')).toBeNull();
    expect(bondbotLastSeenVersionPreference.get()).toBe(BONDBOT_VERSION);

    // Simulate landing on a newer build after previously seeing 0.0.1.
    await act(async () => {
      bondbotLastSeenVersionPreference.set("0.0.1");
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-updated-dialog"]')).toBeTruthy();
    });

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="bondbot-updated-got-it"]')?.click();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-updated-dialog"]')).toBeNull();
    });
    expect(bondbotLastSeenVersionPreference.get()).toBe(BONDBOT_VERSION);
    expect(bondbotPendingUpdateFromPreference.get()).toBeNull();

    await act(async () => root.unmount());
  });

  it("shows release notes immediately for returning browsers missing a stored last-seen version", async () => {
    localStorage.setItem("rakazo:space-id", "space-1");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<BondBotUpdatedPrompt />);
    });

    await vi.waitFor(() => {
      const dialog = document.querySelector('[data-testid="bondbot-updated-dialog"]');
      expect(dialog).toBeTruthy();
      expect(dialog?.textContent).toContain(`v${BONDBOT_VERSION}`);
    });

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="bondbot-updated-got-it"]')?.click();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="bondbot-updated-dialog"]')).toBeNull();
    });
    expect(bondbotLastSeenVersionPreference.get()).toBe(BONDBOT_VERSION);

    await act(async () => root.unmount());
  });
});
