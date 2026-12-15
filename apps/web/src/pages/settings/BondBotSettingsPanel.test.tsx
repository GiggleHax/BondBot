// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { previewCueMock, previewVoiceMock, stopPreviewMock, rpcMock, meState } = vi.hoisted(() => {
  const meState = { liveUpdates: false };
  return {
    meState,
    previewCueMock: vi.fn(async () => 400),
    previewVoiceMock: vi.fn(async () => 500),
    stopPreviewMock: vi.fn(),
    rpcMock: {
      me: vi.fn(async () => ({
        chatPreferences: {
          notificationSounds: false,
          liveUpdates: meState.liveUpdates,
          streamReplies: true,
          composerModelPicker: true,
        },
      })),
      preferences: {
        update: vi.fn(async ({ chatPreferences }: { chatPreferences: Record<string, boolean> }) => {
          if (chatPreferences.liveUpdates !== undefined) {
            meState.liveUpdates = Boolean(chatPreferences.liveUpdates);
          }
          return {
            chatPreferences: {
              notificationSounds: Boolean(chatPreferences.notificationSounds),
              liveUpdates: meState.liveUpdates,
              streamReplies: true,
              composerModelPicker: true,
            },
          };
        }),
      },
    },
  };
});

vi.mock("../../lib/sounds/chat-sounds", () => ({
  chatSounds: {
    previewCue: previewCueMock,
    previewVoice: previewVoiceMock,
    stopPreview: stopPreviewMock,
  },
}));

vi.mock("../../lib/query/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));

import { screenBackdropPreference } from "../../components/screen-backdrop/screen-backdrop-pref";
import { themeMotionPreference } from "../../components/theme-backdrop/theme-motion-pref";
import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import { mutedChatSoundsPreference } from "../../lib/preferences/chat-sound-mutes-pref";
import { typingEffectPreference } from "../../lib/preferences/chat-style-prefs";
import { QueryUserProvider } from "../../lib/query/query";
import { reasoningPreference } from "../../lib/reasoning-preference";
import { BondBotSettingsPanel } from "./BondBotSettingsPanel";

function resetFeaturePreferences() {
  localStorage.clear();
  for (const pref of Object.values(bondbotFeatures)) pref.set(true);
  reasoningPreference.set(true);
  typingEffectPreference.set(true);
  screenBackdropPreference.set(true);
  themeMotionPreference.set("on");
  localStorage.clear();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  resetFeaturePreferences();
  mutedChatSoundsPreference.set([]);
  meState.liveUpdates = false;
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function mountPanel() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <QueryUserProvider value="user-1">
          <BondBotSettingsPanel />
        </QueryUserProvider>
      </QueryClientProvider>,
    );
  });
  return {
    container,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const FEATURE_SWITCH_TEST_IDS = [
  "bondbot-feature-multiview",
  "bondbot-feature-dockedScreen",
  "bondbot-feature-connectionBars",
  "bondbot-feature-hostStats",
  "bondbot-feature-stopAllButton",
  "bondbot-feature-voiceNotes",
  "bondbot-feature-largeUploads",
  "bondbot-feature-reasoning",
  "bondbot-feature-typingEffect",
  "bondbot-feature-foldLongMessages",
  "bondbot-feature-modelSwitchFx",
  "bondbot-feature-screenBackdrop",
  "bondbot-feature-themeMotion",
] as const;

function switchStates(container: HTMLElement): (string | null | undefined)[] {
  return FEATURE_SWITCH_TEST_IDS.map((testId) =>
    container
      .querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)
      ?.getAttribute("aria-checked"),
  );
}

it("defaults every BondBot feature to on and persists a toggle", async () => {
  expect(bondbotFeatures.multiview.get()).toBe(true);
  expect(reasoningPreference.get()).toBe(true);
  expect(themeMotionPreference.get()).toBe("on");

  const view = await mountPanel();
  expect(switchStates(view.container)).toEqual(FEATURE_SWITCH_TEST_IDS.map(() => "true"));
  const allButton = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-features-toggle-all"]',
  );
  expect(allButton?.textContent).toBe("Turn all off");

  const multiviewSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-feature-multiview"]',
  );
  await act(async () => multiviewSwitch?.click());
  expect(bondbotFeatures.multiview.get()).toBe(false);
  expect(localStorage.getItem("bondbot.feature.multiview")).toBe("off");
  expect(allButton?.textContent).toBe("Turn all on");
  await view.cleanup();
});

it("turns every BondBot feature on or off at once", async () => {
  for (const pref of Object.values(bondbotFeatures)) pref.set(false);
  reasoningPreference.set(false);
  typingEffectPreference.set(false);
  screenBackdropPreference.set(false);
  themeMotionPreference.set("off");

  const view = await mountPanel();
  const allButton = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="bondbot-features-toggle-all"]',
  );
  await act(async () => allButton?.click());
  expect(switchStates(view.container)).toEqual(FEATURE_SWITCH_TEST_IDS.map(() => "true"));
  expect(screenBackdropPreference.get()).toBe(true);
  expect(themeMotionPreference.get()).toBe("on");

  await act(async () => allButton?.click());
  expect(switchStates(view.container)).toEqual(FEATURE_SWITCH_TEST_IDS.map(() => "false"));
  expect(bondbotFeatures.multiview.get()).toBe(false);
  expect(themeMotionPreference.get()).toBe("off");
  await view.cleanup();
});

it("auditions cues and thinking/typing voices even while sounds are disabled", async () => {
  const view = await mountPanel();

  const sentPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-sent"]',
  );
  expect(sentPlay).not.toBeNull();
  await act(async () => sentPlay?.click());
  expect(previewCueMock).toHaveBeenCalledWith("sent");

  const blipsPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-thinking-mainframe-blips"]',
  );
  expect(blipsPlay).not.toBeNull();
  await act(async () => blipsPlay?.click());
  expect(previewVoiceMock).toHaveBeenCalledWith(
    "thinking",
    expect.objectContaining({ id: "mainframe-blips" }),
  );

  const typingPlay = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-preview-typing-pc-speaker"]',
  );
  expect(typingPlay).not.toBeNull();
  await act(async () => typingPlay?.click());
  expect(previewVoiceMock).toHaveBeenCalledWith(
    "typing",
    expect.objectContaining({ id: "pc-speaker" }),
  );

  await view.cleanup();
  expect(stopPreviewMock).toHaveBeenCalled();
});

async function choose(picker: HTMLButtonElement | null, name: string) {
  await act(async () => picker?.click());
  const option = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (candidate) => candidate.textContent === name,
    );
    expect(found).toBeDefined();
    return found!;
  });
  await act(async () => option.click());
}

it("starts on the retro sounds and lists the voices of the style a person picks", async () => {
  const view = await mountPanel();
  const voices = () =>
    [...view.container.querySelectorAll('[data-testid^="sound-preview-keys-"]')].map(
      (button) => button.textContent,
    );
  const picker = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-style-picker"]',
  );
  expect(picker?.textContent).toContain("Retro computer");
  expect(voices()).toEqual(["Hacker deck"]);
  await choose(picker, "All of them");
  expect(localStorage.getItem("bondbot.soundStyle")).toBe("all");
  expect(voices()).toEqual(["Hacker deck", "Nailgun", "Pulsar key"]);
  await view.cleanup();
});

it("saves the needs-attention sound a person picks and plays it", async () => {
  const view = await mountPanel();
  const picker = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="attention-sound-picker"]',
  );
  expect(picker?.textContent).toContain("Match sound style");
  await choose(picker, "Same as Error");
  expect(localStorage.getItem("bondbot.attentionSound")).toBe("error");
  expect(picker?.textContent).toContain("Same as Error");
  expect(previewCueMock).toHaveBeenCalledWith("attention");
  await view.cleanup();
});

it("toggles live work updates via account chat preferences", async () => {
  const view = await mountPanel();

  const toggle = await vi.waitFor(() => {
    const found = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="bondbot-feature-liveUpdates"]',
    );
    expect(found?.getAttribute("aria-checked")).toBe("false");
    return found!;
  });

  await act(async () => toggle.click());
  expect(rpcMock.preferences.update).toHaveBeenCalledWith({
    chatPreferences: { liveUpdates: true },
  });
  await vi.waitFor(() => {
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  await view.cleanup();
});
