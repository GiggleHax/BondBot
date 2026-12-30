// @vitest-environment jsdom

import type { ThreadMessage } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRowKeys } from "../rows/use-row-keys";
import { useUnseenReplies } from "./JumpToLatest";

const message = (id: string, seq: number | undefined, role: ThreadMessage["role"] = "bot") =>
  ({
    id,
    threadId: "t1",
    seq,
    role,
    blocks: [{ kind: "text", text: id }],
    createdAt: "2026-01-01T00:00:00.000Z",
  }) as ThreadMessage;

let container: HTMLDivElement;
let root: Root;
let unseen = -1;

function Probe({ messages, atEnd }: { messages: ThreadMessage[]; atEnd: boolean }) {
  const scroll = { current: null };
  const button = { current: null };
  unseen = useUnseenReplies(messages, atEnd, scroll, button).unseen;
  return null;
}

function RowKeys({ messages }: { messages: ThreadMessage[] }) {
  useRowKeys(messages);
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("settles when a live reply has no seq yet, instead of rendering forever", async () => {
  const stored = [message("a", 1, "user"), message("b", 2)];
  await act(async () => root.render(<Probe messages={stored} atEnd />));
  // A live message arrives from an event with no seq until the next refresh.
  const withLive = [...stored, message("c", undefined)];
  await act(async () => root.render(<Probe messages={withLive} atEnd />));
  expect(unseen).toBe(0);
});

it("counts a seq-less live reply as unseen while the reader is scrolled up", async () => {
  const stored = [message("a", 1, "user"), message("b", 2)];
  await act(async () => root.render(<Probe messages={stored} atEnd />));
  await act(async () => root.render(<Probe messages={stored} atEnd={false} />));
  await act(async () =>
    root.render(<Probe messages={[...stored, message("c", undefined)]} atEnd={false} />),
  );
  expect(unseen).toBe(1);
});

it("keeps row keys stable when a message id is repeated", async () => {
  const messages = [message("a", 1), message("a", 1), message("b", 2)];
  await act(async () => root.render(<RowKeys messages={messages} />));
  await act(async () => root.render(<RowKeys messages={[...messages]} />));
});
