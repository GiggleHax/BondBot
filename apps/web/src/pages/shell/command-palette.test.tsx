// @vitest-environment ctrl-dom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { Bot, SearchHit, ThreadMessage } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CommandPaletteAction } from "./command-palette";
import { CommandPalette } from "./command-palette";
import { talkAround } from "./command-palette-search";
import type { PaletteSearch } from "./use-palette-search";

const bots = [
  { id: "bot-1", name: "First", description: "", preview: "", avatarSet: "default" },
  { id: "bot-2", name: "Second", description: "", preview: "", avatarSet: "default" },
] as unknown as Bot[];

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollIntoView = () => {};
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  delete window.rakazoDesktop;
});

async function open({
  actions = [],
  bots: shown = bots,
  onSelectBot = () => {},
  found,
}: {
  actions?: CommandPaletteAction[];
  bots?: Bot[];
  onSelectBot?: (id: string) => void;
  found?: PaletteSearch;
} = {}) {
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <CommandPalette
          open
          onOpenChange={() => {}}
          bots={shown}
          onSelectBot={onSelectBot}
          actions={actions}
          found={found}
        />
      </I18nProvider>,
    ),
  );
}

const shortcutHints = () => [...document.querySelectorAll("kbd")].map((kbd) => kbd.textContent);

const pressMod1 = () => {
  const event = new KeyboardEvent("keydown", { key: "1", ctrlKey: true, cancelable: true });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
};

it("names the search input so a screen reader announces it", async () => {
  await open({ bots: [] });
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]');
  // aria-label wins the name computation; without it the name comes from cmdk's label element.
  const name =
    input?.getAttribute("aria-label") ||
    [...(input?.labels ?? [])].map((label) => label.textContent).join(" ");
  expect(name?.trim()).toBe("Search");
});

it("matches an action by its alternate search terms", async () => {
  await open({
    actions: [
      {
        id: "computer",
        label: "Computers & phones",
        keywords: ["Pair phone", "Phone access"],
        icon: () => null,
        onSelect: () => {},
      },
    ],
  });
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  for (const query of ["unrelated", "pair phone", "phone access"]) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(Boolean(document.querySelector('[data-testid="command-palette-action-computer"]'))).toBe(
      query !== "unrelated",
    );
  }
});

it("shows no number shortcut hints in a browser", async () => {
  await open();
  expect(document.querySelector('[data-testid="command-palette-bot-bot-1"]')).not.toBeNull();
  expect(shortcutHints()).toEqual([]);
});

it("shows number shortcut hints in the desktop app", async () => {
  window.rakazoDesktop = {} as never;
  await open();
  expect(shortcutHints()).toHaveLength(2);
  expect(shortcutHints()[0]).toMatch(/1$/);
  expect(shortcutHints()[1]).toMatch(/2$/);
});

it("leaves Cmd/Ctrl+number to the browser", async () => {
  const onSelectBot = vi.fn();
  await open({ onSelectBot });
  expect(pressMod1().defaultPrevented).toBe(false);
  expect(onSelectBot).not.toHaveBeenCalled();
});

it("selects the bot on Cmd/Ctrl+number in the desktop app", async () => {
  window.rakazoDesktop = {} as never;
  const onSelectBot = vi.fn();
  await open({ onSelectBot });
  expect(pressMod1().defaultPrevented).toBe(true);
  expect(onSelectBot).toHaveBeenCalledWith("bot-1");
});

it("groups what the search found and leads with it", async () => {
  const hits = [
    {
      kind: "file",
      botId: "bot-1",
      botName: "First",
      title: "plan.pdf",
      snippet: "",
      artifactId: "f",
    },
    { kind: "link", botId: "bot-2", botName: "Second", title: "plan notes", snippet: "" },
  ] as unknown as SearchHit[];
  const planner = { ...bots[0]!, id: "bot-3", name: "Weekly plan" };
  await open({ bots: [planner], found: { hits, searching: false, error: null } });
  expect(document.querySelector('[data-testid="command-palette-file"]')).toBeNull();
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "plan");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(rows.map((row) => row.dataset.testid)).toEqual([
    "command-palette-file",
    "command-palette-link",
    "command-palette-bot-bot-3",
  ]);
  expect(rows[0]?.getAttribute("aria-selected")).toBe("true");
});

it("shows the found message between the nearest ones that say something", () => {
  const message = (id: string, text?: string) =>
    ({
      id,
      blocks: text ? [{ kind: "text", text }] : [{ kind: "tools" }],
    }) as unknown as ThreadMessage;
  const messages = [
    message("a", "one"),
    message("b", "two"),
    message("tools"),
    message("hit", "three"),
    message("c", "four"),
    message("d", "five"),
  ];
  expect(talkAround(messages, "hit").map(({ id }) => id)).toEqual(["b", "hit", "c"]);
  expect(talkAround(messages, "gone")).toEqual([]);
});
