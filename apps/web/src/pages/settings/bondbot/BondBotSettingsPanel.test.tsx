// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const {
  previewCueMock,
  previewCueOptionMock,
  previewVoiceMock,
  stopPreviewMock,
  rpcMock,
  meState,
} = vi.hoisted(() => {
  const meState = { liveUpdates: false };
  return {
    meState,
    previewCueMock: vi.fn(async () => 400),
    previewCueOptionMock: vi.fn(async () => 400),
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

vi.mock("../../../lib/sounds/chat-sounds", () => ({
  chatSounds: {
    previewCue: previewCueMock,
    previewCueOption: previewCueOptionMock,
    previewVoice: previewVoiceMock,
    stopPreview: stopPreviewMock,
  },
}));

vi.mock("../../../lib/query/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));

import { screenBackdropPreference } from "../../../components/screen-backdrop/screen-backdrop-pref";
import { themeMotionPreference } from "../../../components/theme-backdrop/theme-motion-pref";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";
import { mutedChatSoundsPreference } from "../../../lib/preferences/chat-sound-mutes-pref";
import {
  activeCustomMixIdPreference,
  customSoundMixesPreference,
  disabledChatSoundsPreference,
} from "../../../lib/preferences/chat-sound-selections-pref";
import { typingEffectPreference } from "../../../lib/preferences/chat-style-prefs";
import { soundStylePreference } from "../../../lib/preferences/sound-style-pref";
import { QueryUserProvider } from "../../../lib/query/query";
import { reasoningPreference } from "../../../lib/reasoning-preference";
import { DEFAULT_SOUND_STYLE } from "../../../lib/sounds/sound-styles";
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
  soundStylePreference.set(DEFAULT_SOUND_STYLE);
  disabledChatSoundsPreference.set({});
  customSoundMixesPreference.set([]);
  activeCustomMixIdPreference.set(null);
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

it("auditions sounds automatically on dropdown hover and click even while sounds are disabled", async () => {
  soundStylePreference.set("all");
  const view = await mountPanel();

  const sentTrigger = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-sent"]',
  );
  expect(sentTrigger?.textContent).toContain("All (4)");
  await act(async () => sentTrigger?.click());

  const shotgunOption = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>(
      '[data-testid="sound-option-sent-shotgun-pump"]',
    );
    expect(found).not.toBeNull();
    return found!;
  });
  await act(async () => {
    shotgunOption.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  });
  await vi.waitFor(() => {
    expect(previewCueOptionMock).toHaveBeenCalledWith("sent", "shotgun-pump");
  });

  await act(async () => shotgunOption.click());
  expect(disabledChatSoundsPreference.get().sent).toEqual(["shotgun-pump"]);
  expect(sentTrigger?.textContent).toContain("3 of 4 active");

  const thinkingTrigger = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-thinking"]',
  );
  await act(async () => thinkingTrigger?.click());
  const pinDropOption = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>(
      '[data-testid="sound-option-thinking-pin-drop"]',
    );
    expect(found).not.toBeNull();
    return found!;
  });
  // Turning a sound off does not preview; turning it back on previews immediately.
  await act(async () => pinDropOption.click());
  expect(previewVoiceMock).not.toHaveBeenCalled();
  await act(async () => pinDropOption.click());
  expect(previewVoiceMock).toHaveBeenCalledWith(
    "thinking",
    expect.objectContaining({ id: "pin-drop" }),
  );
  // Turn one off so "Select all" re-enables all 3 below.
  await act(async () => pinDropOption.click());

  const selectAllBtn = document.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-all-thinking"]',
  );
  await act(async () => selectAllBtn?.click());
  expect(thinkingTrigger?.textContent).toContain("All (3)");
  const onlyFirstBtn = document.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-all-thinking"]',
  );
  await act(async () => onlyFirstBtn?.click());
  expect(thinkingTrigger?.textContent).toContain("Machine murmur");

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

it("defaults to Retro computer and supports preset switching, mix and match, and saved custom mixes", async () => {
  const view = await mountPanel();
  const stylePicker = () =>
    view.container.querySelector<HTMLButtonElement>('[data-testid="sound-style-picker"]');
  expect(stylePicker()?.textContent).toContain("Retro computer");
  expect(view.container.querySelector('[data-testid="sound-picker-keys"]')?.textContent).toContain(
    "All (2)",
  );
  const keysToggle = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="chat-sound-keys"]',
  );
  expect(keysToggle?.getAttribute("aria-checked")).toBe("true");
  await act(async () => keysToggle?.click());
  expect(keysToggle?.getAttribute("aria-checked")).toBe("false");
  await act(async () => keysToggle?.click());
  expect(keysToggle?.getAttribute("aria-checked")).toBe("true");
  expect(
    view.container.querySelector('[data-testid="sound-picker-thinking"]')?.textContent,
  ).toContain("2 of 3 active");
  expect(
    view.container.querySelector('[data-testid="sound-picker-typing"]')?.textContent,
  ).toContain("6 of 7 active");
  expect(view.container.querySelector('[data-testid="sound-picker-tools"]')?.textContent).toContain(
    "Signal blip",
  );
  expect(
    view.container.querySelector('[data-testid="sound-picker-attention"]')?.textContent,
  ).toContain("2 of 3 active");

  await choose(stylePicker(), "All of them");
  expect(localStorage.getItem("bondbot.soundStyle")).toBe("all");
  expect(
    view.container.querySelector('[data-testid="sound-picker-thinking"]')?.textContent,
  ).toContain("All (3)");

  await choose(stylePicker(), "Retro computer");
  expect(localStorage.getItem("bondbot.soundStyle")).toBeNull();
  expect(view.container.querySelector('[data-testid="sound-picker-sent"]')?.textContent).toContain(
    "3 of 4 active",
  );

  const sentTrigger = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-sent"]',
  );
  await act(async () => sentTrigger?.click());
  const shotgunOption = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>(
      '[data-testid="sound-option-sent-shotgun-pump"]',
    );
    expect(found).not.toBeNull();
    return found!;
  });
  await act(async () => shotgunOption.click());

  expect(localStorage.getItem("bondbot.soundStyle")).toBe("all");
  expect(soundStylePreference.get()).toBe("all");
  expect(stylePicker()?.textContent).toContain("Custom mix");
  expect(sentTrigger?.textContent).toContain("All (4)");
  expect(
    view.container.querySelector('[data-testid="sound-picker-thinking"]')?.textContent,
  ).toContain("2 of 3 active");

  // Save the custom mix as a named preset and verify it stays remembered across remounts.
  const saveOpen = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="save-custom-mix-open"]',
  );
  await act(async () => saveOpen?.click());
  const nameInput = view.container.querySelector<HTMLInputElement>(
    '[data-testid="custom-mix-name-input"]',
  )!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(nameInput, "Late Night");
    nameInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saveConfirm = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="save-custom-mix-confirm"]',
  );
  expect(saveConfirm?.disabled).toBe(false);
  await act(async () => saveConfirm?.click());

  expect(customSoundMixesPreference.get()).toHaveLength(1);
  expect(localStorage.getItem("bondbot.customSoundMixes")).toContain("Late Night");
  expect(stylePicker()?.textContent).toContain("Late Night");

  // Switch away to RetroQuake, then switch back to the saved custom mix.
  await choose(stylePicker(), "RetroQuake");
  expect(stylePicker()?.textContent).toContain("RetroQuake");
  expect(sentTrigger?.textContent).toContain("Shotgun pump");

  await choose(stylePicker(), "Late Night");
  expect(stylePicker()?.textContent).toContain("Late Night");
  expect(sentTrigger?.textContent).toContain("All (4)");

  // Remounting preserves the selected saved custom mix.
  await view.cleanup();
  const remounted = await mountPanel();
  expect(
    remounted.container.querySelector('[data-testid="sound-style-picker"]')?.textContent,
  ).toContain("Late Night");
  expect(
    remounted.container.querySelector('[data-testid="sound-picker-sent"]')?.textContent,
  ).toContain("All (4)");
  await remounted.cleanup();
});

it("disables a category when its switch or last sound is turned off", async () => {
  const view = await mountPanel();
  const thinkingSwitch = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="chat-sound-thinking"]',
  );
  const thinkingTrigger = view.container.querySelector<HTMLButtonElement>(
    '[data-testid="sound-picker-thinking"]',
  );
  expect(thinkingSwitch?.getAttribute("aria-checked")).toBe("true");
  await act(async () => thinkingSwitch?.click());
  expect(thinkingSwitch?.getAttribute("aria-checked")).toBe("false");
  expect(thinkingTrigger?.disabled).toBe(true);
  expect(thinkingTrigger?.textContent).toContain("Off");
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
