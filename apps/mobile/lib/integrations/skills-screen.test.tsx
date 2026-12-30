// @vitest-environment ctrl-dom
import type { Deferred } from "@rakazo/core/test-async";
import { deferred, flush } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SkillsScreen from "../../app/(settings)/skills";
import { queryClient } from "../query/query";
import { useSkillLibrary } from "./use-skill-library";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? "")),
}));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../native/native-controls", () => ({ iosAtLeast: () => false }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../native/native", () => ({
  native: {},
  useMobileTokens: () => ({}),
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
vi.mock("../../components/native/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../../components/ui/load-failure", () => ({
  LoadFailure: ({ message, onRetry }: { message: string; onRetry: () => void }) => (
    <div>
      <button type="button" onClick={onRetry}>
        {message}
      </button>
      <button type="button" onClick={onRetry}>
        Retry
      </button>
    </div>
  ),
}));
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
    TextInput: () => null,
    Platform: {
      OS: "ios",
      select: <T,>(values: { ios?: T; default?: T }) => values.ios ?? values.default,
    },
    StyleSheet: { create: (styles: unknown) => styles },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
  };
});

const catalog = { entries: [], unavailableRegistries: [] as string[] };
let container: HTMLDivElement;
let root: Root;
let library: ReturnType<typeof useSkillLibrary>;
function Probe({ query }: { query: string }) {
  library = useSkillLibrary(query, "");
  return null;
}
async function settle() {
  await act(flush);
}
async function renderLibrary(query = "") {
  await act(async () => root.render(<Probe query={query} />));
  await settle();
}
async function renderScreen() {
  await act(async () => root.render(<SkillsScreen />));
  await settle();
}
const spinner = () => container.querySelector('[role="status"]');
const retry = () =>
  [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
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

it("shows your own skills and settles the browse list", async () => {
  await renderScreen();
  expect(container.textContent).toContain("Own skill");
  expect(container.textContent).not.toContain("Plugin skill");
  expect(spinner()).toBeNull();
  expect(retry()).toBeUndefined();
});

it("offers Retry when a browse read fails and loads again from it", async () => {
  let fail = true;
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "capabilities/list" && fail) throw new Error("offline");
    return method === "marketplace/catalog" ? catalog : [];
  });
  await renderScreen();
  expect(container.textContent).toContain("Some plugins could not be loaded.");
  expect(spinner()).toBeNull();

  let finish!: Deferred<unknown[]>;
  fail = false;
  mocks.rpc.mockImplementation((method: string) => {
    if (method !== "capabilities/list")
      return Promise.resolve(method === "marketplace/catalog" ? catalog : []);
    finish = deferred<unknown[]>();
    return finish.promise;
  });
  await act(async () => retry()?.click());
  await settle();
  expect(spinner()).not.toBeNull();
  expect(retry()).toBeUndefined();
  await act(async () => finish.resolve([]));
  await settle();
  expect(spinner()).toBeNull();
  expect(container.textContent).not.toContain("Some plugins could not be loaded.");
});

it("offers Retry when your skills fail to load and loads only them again", async () => {
  mocks.rpc.mockImplementation(async (method: string) => {
    if (method === "agentSkills/list") throw new Error("offline");
    return method === "marketplace/catalog" ? catalog : [];
  });
  await renderScreen();
  const failure = () =>
    [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.startsWith("Could not load your skills"),
    );
  expect(failure()).toBeDefined();
  expect(container.textContent).not.toContain("Some plugins could not be loaded.");

  const recovered = deferred<unknown[]>();
  mocks.rpc.mockReset().mockReturnValue(recovered.promise);
  await act(async () => failure()?.click());
  await settle();
  expect(mocks.rpc.mock.calls).toEqual([["agentSkills/list"]]);
  expect(spinner()).not.toBeNull();
  await act(async () => recovered.resolve([{ id: "own", name: "Own skill", source: "user" }]));
  await settle();
  expect(failure()).toBeUndefined();
  expect(container.textContent).toContain("Own skill");
});

it("marks the list partial when a plugin registry is unavailable", async () => {
  mocks.rpc.mockImplementation(async (method: string) =>
    method === "marketplace/catalog" ? { ...catalog, unavailableRegistries: ["registry"] } : [],
  );
  await renderScreen();
  expect(container.textContent).toContain("Some plugins could not be loaded.");
});

it("shows personal skills separately and settles Browse", async () => {
  await renderLibrary();
  expect(library.ownSkills.map((skill) => skill.id)).toEqual(["own"]);
  expect(library.state).toBe("ready");
});

it.each([
  ["capabilities/list", "capabilities"],
  ["agentSkills/list", "skills"],
] as const)("retries only the failed %s read", async (method, read) => {
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === method) throw new Error("offline");
    return name === "marketplace/catalog" ? catalog : [];
  });
  await renderLibrary();
  expect(library[read].error?.message).toBe("offline");
  expect(library.state).toBe("ready");
  const recovered = deferred<unknown[]>();
  mocks.rpc.mockReset().mockReturnValue(recovered.promise);
  await act(async () => {
    void library[read].refetch();
  });
  await settle();
  expect(mocks.rpc.mock.calls).toEqual([[method]]);
  expect(library[read].isFetching).toBe(true);
  await act(async () => recovered.resolve([]));
  await settle();
  expect(library[read].isSuccess).toBe(true);
});

it("finds a pack by its installed member and selects the exact same-source install", async () => {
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
  await renderLibrary();
  expect(
    library.matchingPacks.map(({ kind, skillCount, install }) => [install.id, kind, skillCount]),
  ).toEqual([
    ["first", "mixed", 1],
    ["second", "skills-only", 1],
  ]);
  await renderLibrary("mine");
  expect(library.matchingPacks.map(({ install }) => library.installedPackParams(install))).toEqual([
    expect.objectContaining({ installId: "second", skillsOnly: "1", installedPack: "1" }),
  ]);
  expect(
    mocks.rpc.mock.calls.some(([method]) => method === "marketplace/skillDirectorySearch"),
  ).toBe(false);
});
