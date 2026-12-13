// @vitest-environment jsdom
import { deferred, flush } from "@rakazo/core/test-async";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../query/query";
import { useSkillLibrary } from "./use-skill-library";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: (method: string) => rpc(method),
}));

const catalog = { entries: [], unavailableRegistries: [] as string[] };
let root: Root;
let library: ReturnType<typeof useSkillLibrary>;
function Probe({ query }: { query: string }) {
  library = useSkillLibrary(query, "");
  return null;
}
async function render(query = "") {
  await act(async () => root.render(<Probe query={query} />));
  await act(flush);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient.clear();
  rpc
    .mockReset()
    .mockImplementation(async (method: string) =>
      method === "marketplace/catalog" ? catalog : [],
    );
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("shows personal skills separately and settles Browse", async () => {
  rpc.mockImplementation(async (method: string) => {
    if (method === "marketplace/catalog") return catalog;
    if (method === "agentSkills/list")
      return [
        { id: "own", name: "Own skill", source: "user" },
        { id: "bundled", name: "Plugin skill", source: "plugin" },
      ];
    return [];
  });
  await render();
  expect(library.ownSkills.map((skill) => skill.id)).toEqual(["own"]);
  expect(library.state).toBe("ready");
});

it.each([
  ["capabilities/list", "capabilities"],
  ["agentSkills/list", "skills"],
] as const)("retries only the failed %s read", async (method, read) => {
  rpc.mockImplementation(async (name: string) => {
    if (name === method) throw new Error("offline");
    return name === "marketplace/catalog" ? catalog : [];
  });
  await render();
  expect(library[read].error?.message).toBe("offline");
  expect(library.state).toBe("ready");
  const recovered = deferred<unknown[]>();
  rpc.mockReset().mockReturnValue(recovered.promise);
  await act(async () => {
    void library[read].refetch();
  });
  await act(flush);
  expect(rpc.mock.calls).toEqual([[method]]);
  expect(library[read].isFetching).toBe(true);
  await act(async () => recovered.resolve([]));
  await act(flush);
  expect(library[read].isSuccess).toBe(true);
});

it("marks Browse partial when a registry is unavailable", async () => {
  rpc.mockImplementation(async (method: string) =>
    method === "marketplace/catalog" ? { ...catalog, unavailableRegistries: ["registry"] } : [],
  );
  await render();
  expect(library.state).toBe("partial");
});

it("finds a pack by its installed member and selects the exact same-source install", async () => {
  const common = { kind: "plugin", source: "https://example.test/research" };
  rpc.mockImplementation(async (method: string) => {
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
  expect(
    library.matchingPacks.map(({ kind, skillCount, install }) => [install.id, kind, skillCount]),
  ).toEqual([
    ["first", "mixed", 1],
    ["second", "skills-only", 1],
  ]);
  await render("mine");
  expect(library.matchingPacks.map(({ install }) => library.installedPackParams(install))).toEqual([
    expect.objectContaining({ installId: "second", skillsOnly: "1", installedPack: "1" }),
  ]);
  expect(rpc.mock.calls.some(([method]) => method === "marketplace/skillDirectorySearch")).toBe(
    false,
  );
});
