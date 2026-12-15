// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FleetStatusTicker } from "./FleetStatusTicker";
import type { FleetOverview } from "./fleet-api";

const overview: FleetOverview = {
  runningCount: 0,
  needsYouCount: 0,
  vpnAlertCount: 0,
  todayCostUsd: 0,
  bots: [],
  updatedAt: "2026-12-15T10:00:00.000Z",
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

const render = (props: Partial<ComponentProps<typeof FleetStatusTicker>>) =>
  act(() =>
    root.render(
      <FleetStatusTicker
        overview={overview}
        inboxCount={0}
        onOpenMissionControl={() => {}}
        onOpenFleetWall={() => {}}
        onOpenInbox={() => {}}
        onOpenLog={() => {}}
        logMarker={false}
        restarting={null}
        {...props}
      />,
    ),
  );
const logButton = () => host.querySelector('[data-testid="open-computer-log-btn"]');
const restarting = () => host.querySelector('[data-testid="fleet-restarting"]');

it("marks the Log button only while there is an unseen failure", async () => {
  await render({ logMarker: false });
  expect(logButton()?.querySelector('[data-testid="computer-log-marker"]')).toBeNull();
  await render({ logMarker: true });
  expect(logButton()?.querySelector('[data-testid="computer-log-marker"]')).not.toBeNull();
});

it("shows a restart's step and progress only while one runs", async () => {
  await render({ restarting: null });
  expect(restarting()).toBeNull();

  await render({
    restarting: { name: "Ada’s computer", stepNumber: 3, totalSteps: 5, elapsedMs: 28_000 },
  });
  const facts = [...(restarting()?.querySelectorAll("p > span") ?? [])].map(
    (item) => item.textContent,
  );
  expect(facts).toEqual(["Ada’s computer", "restarting", "step 3 of 5", "0:28"]);
  expect(restarting()?.querySelectorAll('[data-testid="fleet-restarting-segment"]')).toHaveLength(
    5,
  );
});

// At the narrowest sidebar (256px) the strip has 214px inside, too little for four labelled buttons
// (about 256px at their natural width), so they sit two by two until the strip has 20rem.
it("lays the four buttons out so none can be pushed out of a narrow strip", async () => {
  await render({ logMarker: true });
  expect(host.querySelector('[data-testid="fleet-status-ticker"]')?.classList).toContain(
    "@container",
  );
  const row = host.querySelector('[data-testid="fleet-ticker-actions"]');
  expect([...(row?.classList ?? [])]).toEqual(
    expect.arrayContaining(["grid", "grid-cols-2", "@min-[20rem]:grid-cols-4"]),
  );
  const buttons = [...(row?.querySelectorAll(":scope > button") ?? [])];
  expect(buttons.map((button) => button.getAttribute("data-testid"))).toEqual([
    "open-mission-control-btn",
    "open-fleet-wall-btn",
    "open-approvals-inbox-btn",
    "open-computer-log-btn",
  ]);
  for (const button of buttons) {
    expect(button.classList).toContain("min-w-0");
    expect(button.querySelector("span")?.classList).toContain("truncate");
  }
});

it("truncates a long computer name instead of widening the strip", async () => {
  await render({
    restarting: { name: "A".repeat(200), stepNumber: 1, totalSteps: 4, elapsedMs: 0 },
  });
  const name = host.querySelector('[data-testid="fleet-restarting-name"]');
  expect(name?.classList).toContain("truncate");
  expect(name?.classList).toContain("min-w-0");
});
