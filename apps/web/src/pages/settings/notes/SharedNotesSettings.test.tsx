// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { MemoryDocument } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const memory = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("../../../lib/query/rpc", () => {
  const client = { memory };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => "space-1",
  };
});

import { SpaceSharedNotesPage } from "./SharedNotesSettings";

const initialDocs = (): MemoryDocument[] => [
  {
    id: "doc-main",
    scope: "user",
    botId: null,
    path: "MEMORY.md",
    content: "Prefers concise replies",
    revision: 3,
    updatedAt: "2026-12-19T00:00:00.000Z",
  },
  {
    id: "doc-archive",
    scope: "user",
    botId: null,
    path: "ARCHIVE.md",
    content: "Old archived notes",
    revision: 2,
    updatedAt: "2026-12-18T00:00:00.000Z",
  },
  {
    id: "doc-log",
    scope: "user",
    botId: null,
    path: "2026-12-17.md",
    content: "Daily note",
    revision: 1,
    updatedAt: "2026-12-17T00:00:00.000Z",
  },
];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  for (const fn of Object.values(memory)) fn.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 4; i += 1) await act(flush);
}

async function renderPage(docs: MemoryDocument[] = initialDocs()) {
  memory.list.mockResolvedValue(docs);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <SpaceSharedNotesPage space={{ id: "space-1", name: "Shared memory" }} onBack={vi.fn()} />
        </QueryClientProvider>
      </I18nProvider>,
    );
  });
  await settle();
}

function findButton(label: string, scope: ParentNode = document) {
  return [...scope.querySelectorAll("button")].find((btn) =>
    btn.textContent?.trim().includes(label),
  );
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
}

it("renders Option B command bar with category pills and Wipe all", async () => {
  await renderPage();
  expect(host.textContent).toContain("CORE · CLEARS");
  expect(host.textContent).toContain("ARCHIVED");
  expect(host.textContent).toContain("DELETABLE");
  expect(findButton("Wipe all", host)).toBeDefined();
});

it("warns before Wipe all clears main memory and deletes other docs", async () => {
  const docs = initialDocs();
  await renderPage(docs);
  memory.update.mockResolvedValue({ ...docs[0], content: "", revision: 4 });
  memory.remove.mockResolvedValue({ ok: true });
  memory.list.mockResolvedValue([{ ...docs[0], content: "", revision: 4 }]);

  await click(findButton("Wipe all", host)!);

  const dialog = document.querySelector('[role="alertdialog"]');
  expect(dialog?.textContent).toContain("Are you sure you want to delete main memory?");
  expect(dialog?.textContent).toContain("Main memory (MEMORY.md)");

  await click(findButton("Yes, wipe main + 2", dialog!)!);

  expect(memory.update).toHaveBeenCalledWith({
    documentId: "doc-main",
    content: "",
    expectedRevision: 3,
  });
  expect(memory.remove).toHaveBeenCalledWith({ documentId: "doc-archive" });
  expect(memory.remove).toHaveBeenCalledWith({ documentId: "doc-log" });
});

it("deletes selected non-main docs with inline confirm without the main memory warning", async () => {
  const docs = initialDocs();
  await renderPage(docs);
  memory.remove.mockResolvedValue({ ok: true });
  memory.list.mockResolvedValue([docs[0], docs[2]]);

  const archiveCheckbox = host.querySelector('[aria-label="Select Archive"]')!;
  await click(archiveCheckbox);

  await click(findButton("Delete 1", host)!);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(findButton("Confirm delete (1)", host)).toBeDefined();

  await click(findButton("Confirm delete (1)", host)!);
  expect(memory.update).not.toHaveBeenCalled();
  expect(memory.remove).toHaveBeenCalledWith({ documentId: "doc-archive" });
});

it("warns when clicking Delete directly on the Main memory row", async () => {
  const docs = initialDocs();
  await renderPage(docs);
  memory.update.mockResolvedValue({ ...docs[0], content: "", revision: 4 });
  memory.list.mockResolvedValue([{ ...docs[0], content: "", revision: 4 }, docs[1], docs[2]]);

  await click(findButton("Delete", host)!);

  const dialog = document.querySelector('[role="alertdialog"]');
  expect(dialog?.textContent).toContain("Are you sure you want to delete main memory?");

  await click(findButton("Yes, delete main memory", dialog!)!);
  expect(memory.update).toHaveBeenCalledWith({
    documentId: "doc-main",
    content: "",
    expectedRevision: 3,
  });
  expect(memory.remove).not.toHaveBeenCalled();
});
