// @vitest-environment jsdom
import type { Deferred } from "@rakazo/core/test-async";
import { deferred, flush } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SkillsScreen from "../../app/(settings)/skills";
import { queryClient } from "../query/query";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  push: vi.fn(),
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? "")),
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: mocks.push }),
  useFocusEffect: () => {},
}));
vi.mock("../navigation/screen-header", () => ({ useScreenHeader: () => {} }));
vi.mock("../../components/settings/settings-group", () => ({
  SettingsGroup: ({ label, children }: { label: string; children: ReactNode }) => (
    <section aria-label={label}>
      {label}
      {children}
    </section>
  ),
  SettingsRow: ({
    title,
    detail,
    onPress,
  }: {
    title: string;
    detail?: string;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {title} {detail}
    </button>
  ),
}));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../native/native-controls", () => ({ iosAtLeast: () => false }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../native/native", () => ({
  native: {},
  useThemedStyles: (create: () => unknown) => create(),
}));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: (method: string) => mocks.rpc(method),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/bots/bot-template-icon", () => ({ BotTemplateIcon: () => null }));
vi.mock("../../components/integrations/plugin-icon", () => ({ PluginIcon: () => null }));
vi.mock("../../components/ui/row-accessories", () => ({ Chevron: () => null }));
vi.mock("../../components/integrations/skill-symbol", () => ({ SkillSymbol: () => null }));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    ScrollView: View,
    Text: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
    Pressable: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    ActivityIndicator: () => <span role="status" />,
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
    }: {
      accessibilityLabel: string;
      value: string;
      onChangeText: (text: string) => void;
    }) => (
      <input
        aria-label={accessibilityLabel}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    StyleSheet: { create: (styles: unknown) => styles },
  };
});

const catalog = { entries: [], unavailableRegistries: [] as string[] };
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
  mocks.push.mockClear();
  mocks.rpc.mockReset().mockImplementation(async (method: string) => {
    if (method === "marketplace/catalog") return catalog;
    if (method === "agentSkills/list")
      return [
        { id: "own", name: "Own skill", source: "user" },
        { id: "bundled", name: "Plugin skill", source: "plugin" },
      ];
    return [];
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
async function settle() {
  await act(flush);
}
async function render() {
  await act(async () => root.render(<SkillsScreen />));
  await settle();
}
const spinner = () => container.querySelector('[role="status"]');
const retry = () =>
  [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry");

it("shows your own skills and settles the browse list", async () => {
  await render();
  expect(container.textContent).toContain("Own skill");
  expect(container.textContent).not.toContain("Plugin skill");
  expect(spinner()).toBeNull();
  expect(retry()).toBeUndefined();
});

it("retries the installed inventory without retrying Browse", async () => {
  let fail = true;
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "capabilities/list" && fail) throw new Error("offline");
    return method === "marketplace/catalog" ? catalog : [];
  });
  await render();
  expect(container.textContent).toContain("Could not load installed skill packs");
  expect(spinner()).toBeNull();

  let finish!: Deferred<unknown[]>;
  fail = false;
  mocks.rpc.mockImplementation((method: string) => {
    if (method !== "capabilities/list")
      return Promise.resolve(method === "marketplace/catalog" ? catalog : []);
    finish = deferred<unknown[]>();
    return finish.promise;
  });
  mocks.rpc.mockClear();
  await act(async () => retry()?.click());
  await settle();
  expect(spinner()).not.toBeNull();
  expect(mocks.rpc.mock.calls.map(([method]) => method)).toEqual(["capabilities/list"]);
  expect(retry()).toBeUndefined();
  await act(async () => finish.resolve([]));
  await settle();
  expect(spinner()).toBeNull();
  expect(container.textContent).not.toContain("Could not load installed skill packs");
});

it("offers Retry when your skills fail to load and loads only them again", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "agentSkills/list") throw new Error("offline");
    return method === "marketplace/catalog" ? catalog : [];
  });
  await render();
  expect(container.textContent).toContain("Could not load your skills");
  expect(retry()).toBeDefined();
  expect(container.textContent).not.toContain("Some plugins could not be loaded.");

  const recovered = deferred<unknown[]>();
  mocks.rpc.mockReset().mockReturnValue(recovered.promise);
  await act(async () => retry()?.click());
  await settle();
  expect(mocks.rpc.mock.calls).toEqual([["agentSkills/list"]]);
  expect(spinner()).not.toBeNull();
  await act(async () => recovered.resolve([{ id: "own", name: "Own skill", source: "user" }]));
  await settle();
  expect(retry()).toBeUndefined();
  expect(container.textContent).toContain("Own skill");
});

it("marks the list partial when a plugin registry is unavailable", async () => {
  mocks.rpc.mockImplementation(async (method: string) =>
    method === "marketplace/catalog" ? { ...catalog, unavailableRegistries: ["registry"] } : [],
  );
  await render();
  expect(container.textContent).toContain("Some plugins could not be loaded.");
});

it("finds a pack by its installed member and opens the exact same-source install", async () => {
  const common = { kind: "plugin", source: "https://example.test/research" };
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "marketplace/catalog") throw new Error("offline");
    if (method === "capabilities/list")
      return [
        {
          ...common,
          id: "first",
          name: "Research alpha",
          config: { parts: ["skills", "connector"] },
        },
        { ...common, id: "second", name: "Research beta", config: { parts: ["skills"] } },
        { ...common, id: "third", name: "Connector only", config: { parts: ["connector"] } },
      ];
    if (method === "agentSkills/list")
      return [
        { id: "cite", name: "Cite sources", source: "plugin", installId: "first" },
        { id: "mine", name: "Mine archives", source: "plugin", installId: "second" },
      ];
    return [];
  });
  await render();
  const section = container.querySelector('[aria-label="Installed packs"]');
  expect(section?.textContent).toContain("Research alpha");
  expect(section?.textContent).toContain("Research beta");
  expect(section?.textContent).toContain("1 skill");
  expect(section?.textContent).toContain("Integration");
  expect(section?.textContent).not.toContain("Connector only");
  const search = container.querySelector<HTMLInputElement>('[aria-label="Search skills"]');
  if (!search) throw new Error("Missing skills search");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "mine");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(section?.textContent).not.toContain("Research alpha");
  const row = section?.querySelector("button");
  expect(row?.textContent).toContain("Research beta");
  act(() => row?.click());
  expect(mocks.push).toHaveBeenCalledWith({
    pathname: "/plugin",
    params: expect.objectContaining({ installId: "second", skillsOnly: "1", installedPack: "1" }),
  });
  expect(
    mocks.rpc.mock.calls.some(([method]) => method === "marketplace/skillDirectorySearch"),
  ).toBe(false);
});
