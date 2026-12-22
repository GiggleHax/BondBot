// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { FleetInboxItem } from "@rakazo/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../../../lib/query/query";
import { NeedsYou, sidebarChoices } from "./NeedsYou";

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

const item = (over: Partial<FleetInboxItem>): FleetInboxItem => ({
  id: "ask:m1",
  kind: "approval",
  spaceId: "space",
  spaceName: "Home",
  botId: "bot",
  botName: "Atlas",
  threadId: "thread",
  runId: "run",
  messageId: "m1",
  promptId: null,
  title: "Which drive?",
  detail: null,
  createdAt: "2026-01-01T10:00:00.000Z",
  actions: [
    { id: "main", label: "Main drive", variant: "primary" },
    { id: "old", label: "Old drive", variant: "default" },
  ],
  metadata: { isApproval: false },
  ...over,
});

it("answers a question with the option pressed, never a blanket allow", () => {
  expect(sidebarChoices(item({}))?.map(({ answer }) => answer)).toEqual(["main", "old"]);
});

it("answers an approval the way the chat's card does", () => {
  const approval = item({
    actions: [
      { id: "approve", label: "Allow once", variant: "primary" },
      { id: "deny", label: "Deny", variant: "danger" },
    ],
    metadata: { isApproval: true },
  });
  expect(sidebarChoices(approval)?.map(({ answer }) => answer)).toEqual(["allow", "deny"]);
});

it("sends the person to the chat for anything a press cannot settle", () => {
  expect(sidebarChoices(item({ answerInChat: true }))).toBeNull();
  expect(sidebarChoices(item({ actions: [] }))).toBeNull();
  expect(sidebarChoices(item({ kind: "takeover" }))).toBeNull();
  expect(sidebarChoices(item({ kind: "tool_question" }))).toBeNull();
});

it("sends the choice pressed to the bot that asked, then takes its card away", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  const answers: unknown[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(
      input instanceof Request ? input : new URL(String(input), location.href),
      init,
    );
    if (request.url.includes("/api/fleet/inbox")) return Response.json({ items: [item({})] });
    answers.push({ space: request.headers.get("x-rakazo-space-id"), body: await request.json() });
    return Response.json({ json: { ok: true } });
  });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <NeedsYou onOpen={() => {}} />
          </QueryClientProvider>
        </I18nProvider>,
      ),
    );
    const old = await vi.waitFor(() => {
      const button = [...container.querySelectorAll("button")].find(
        ({ textContent }) => textContent === "Old drive",
      );
      if (!button) throw new Error("no card yet");
      return button;
    });
    await act(async () => old.click());
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="needs-you-card"]')).toBeNull(),
    );
    expect(answers).toEqual([
      {
        space: "space",
        body: { json: { botId: "bot", runId: "run", messageId: "m1", answer: "old" } },
      },
    ]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
