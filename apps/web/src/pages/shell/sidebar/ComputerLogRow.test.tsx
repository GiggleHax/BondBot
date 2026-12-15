// @vitest-environment jsdom
import type { ComputerUpdate } from "@rakazo/contracts";
import type { ComponentProps } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComputerLogRow } from "./ComputerLogRow";

const running: ComputerUpdate = {
  id: "update-1",
  botId: "bot-1",
  name: "Ada",
  mode: "dedicated",
  action: "update",
  status: "running",
  stage: "recreating",
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

const render = (props: Partial<ComponentProps<typeof ComputerLogRow>>) =>
  act(() =>
    root.render(
      <ComputerLogRow
        onOpen={() => {}}
        logMarker={false}
        hasEvents
        update={null}
        startedAt={null}
        {...props}
      />,
    ),
  );
const logButton = () =>
  host.querySelector<HTMLButtonElement>('[data-testid="open-computer-log-btn"]');
const restarting = () => host.querySelector('[data-testid="computer-log-restarting"]');

it("shows nothing when the log has nothing real to show", async () => {
  await render({ hasEvents: false });
  expect(host.innerHTML).toBe("");
  await render({ hasEvents: false, logMarker: true });
  expect(logButton()).not.toBeNull();
  await render({ hasEvents: false, update: running });
  expect(logButton()).not.toBeNull();
});

it("opens the log from its button", async () => {
  const onOpen = vi.fn();
  await render({ onOpen });
  await act(async () => logButton()?.click());
  expect(onOpen).toHaveBeenCalledOnce();
});

it("marks the button only while there is an unseen failure", async () => {
  await render({ logMarker: false });
  expect(logButton()?.querySelector('[data-testid="computer-log-marker"]')).toBeNull();
  await render({ logMarker: true });
  expect(logButton()?.querySelector('[data-testid="computer-log-marker"]')).not.toBeNull();
});

it("shows a restart's step, time and progress only while one runs", async () => {
  await render({ update: null });
  expect(restarting()).toBeNull();

  vi.useFakeTimers({ now: Date.parse("2026-12-15T10:00:28.000Z") });
  await render({ update: running, startedAt: "2026-12-15T10:00:00.000Z" });
  const facts = [...(restarting()?.querySelectorAll("p > span") ?? [])].map(
    (item) => item.textContent,
  );
  expect(facts).toEqual(["Ada’s computer", "restarting", "step 3 of 5", "0:28"]);
  expect(restarting()?.querySelectorAll('[data-testid="computer-log-segment"]')).toHaveLength(5);
});

it("leaves out what the server has not reported yet", async () => {
  await render({ update: { ...running, status: "queued", stage: "preparing" }, startedAt: null });
  const facts = [...(restarting()?.querySelectorAll("p > span") ?? [])].map(
    (item) => item.textContent,
  );
  expect(facts).toEqual(["Ada’s computer", "restarting"]);
});

it("truncates a long computer name instead of widening the sidebar", async () => {
  await render({ update: { ...running, name: "A".repeat(200) } });
  const name = host.querySelector('[data-testid="computer-log-restarting-name"]');
  expect(name?.classList).toContain("truncate");
  expect(name?.classList).toContain("min-w-0");
});
