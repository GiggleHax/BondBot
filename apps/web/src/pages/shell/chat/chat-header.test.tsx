// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { BillingStatus, Bot } from "@rakazo/contracts";
import { BOT_COLORS, MEETING_CALENDAR_RETURN_PARAM } from "@rakazo/contracts";
import type * as UiWeb from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const billing = vi.hoisted(() => ({ status: null as Partial<BillingStatus> | null }));
const writeText = vi.hoisted(() => vi.fn(async () => undefined));
const sessionUsageCalls = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("@rakazo/ui-web", async (importOriginal) => {
  const actual = await importOriginal<typeof UiWeb>();
  const Plain = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    ...actual,
    BotAvatar: () => null,
    Input: (props: Record<string, unknown>) => <input {...props} />,
    GroupAvatar: () => null,
    Button: ({
      variant: _v,
      size: _s,
      ...props
    }: ComponentProps<"button"> & Record<string, unknown>) => <button type="button" {...props} />,
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) =>
      open ? <div role="dialog">{children}</div> : null,
    DialogClose: Plain,
    DialogContent: Plain,
    DialogHeader: Plain,
    DialogTitle: Plain,
  };
});
// Both read live data through popovers of their own; their tests cover them.
vi.mock("../../../components/ConnectionBars", () => ({ ConnectionBars: () => null }));
vi.mock("./area/session-usage-control", () => ({
  ContextRing: () => null,
  MobileSessionUsageRow: () => <div data-testid="mobile-usage-row" />,
  SessionUsagePopover: (props: Record<string, unknown>) => {
    sessionUsageCalls.push(props);
    return null;
  },
}));
vi.mock("../../../components/IconTooltip", () => ({
  IconTooltip: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../meetings/meetings-dialog", () => ({
  default: ({ showCalendar }: { showCalendar?: boolean }) => (
    <div data-testid="meetings-dialog" data-show-calendar={String(Boolean(showCalendar))} />
  ),
}));
vi.mock("../../../components/billing/SubscriptionGate", () => ({
  useBilling: () => ({ status: billing.status, showPlans: () => undefined }),
}));

import { ChatHeader } from "./chat-header";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  billing.status = null;
  sessionUsageCalls.length = 0;
  writeText.mockClear();
  delete window.rakazoDesktop;
  window.innerWidth = 1024;
  vi.unstubAllGlobals();
});

function renderHeader({ inGroup = false } = {}) {
  act(() =>
    root.render(
      <MemoryRouter>
        <ChatHeader
          inGroup={inGroup}
          active={
            inGroup ? undefined : ({ id: "bot-1", name: "Helper", color: BOT_COLORS[0] } as Bot)
          }
          activeGroup={undefined}
          activeSnapshot={null}
          panelOpen={false}
          onOpenNavigation={() => undefined}
          onTogglePanel={() => undefined}
        />
      </MemoryRouter>,
    ),
  );
}

const gift = () => container.querySelector<HTMLButtonElement>('[aria-label="Invite a friend"]');

it("clears the macOS traffic lights beside Open navigation on a narrow desktop window", () => {
  window.rakazoDesktop = { platform: "darwin" } as never;
  renderHeader();
  const spacer = container.querySelector<HTMLElement>('[aria-hidden="true"].app-drag');
  expect(spacer?.style.width).toBe("72px");

  delete window.rakazoDesktop;
  renderHeader();
  expect(container.querySelector(".app-drag")).toBeNull();
});

it("shows no gift when the account cannot invite", () => {
  billing.status = { referral: null };
  renderHeader();
  expect(gift()).toBeNull();
});

it("does not render the Meetings button in the desktop chat header", () => {
  renderHeader();
  expect(container.querySelector('[aria-label="Meetings"]')).toBeNull();
});

it("shows the gift only in a bot chat, as mobile does", () => {
  billing.status = { referral: { url: "https://example.test/sign-up?ref=abc", rewards: 0 } };
  renderHeader({ inGroup: true });
  expect(gift()).toBeNull();
});

it("opens the invite with both rewards and copies the link", async () => {
  billing.status = { referral: { url: "https://example.test/sign-up?ref=abc", rewards: 2 } };
  renderHeader();
  act(() => gift()!.click());
  const dialog = await vi.waitFor(() => {
    const shown = container.querySelector('[role="dialog"]');
    expect(shown).not.toBeNull();
    return shown!;
  });
  expect(dialog.textContent).toContain("Give a friend 2 weeks free");
  expect(dialog.textContent).toContain("They get 2 weeks free.");
  expect(dialog.textContent).toContain(
    "You get a free month when they start their trial with a new card.",
  );
  // The link is also shown, so it can be copied by hand.
  expect(dialog.querySelector<HTMLInputElement>('input[aria-label="Invite link"]')?.value).toBe(
    "https://example.test/sign-up?ref=abc",
  );
  expect(dialog.textContent).toContain("2 free months earned");
  const copy = [...dialog.querySelectorAll("button")].find(
    (button) => button.textContent === "Copy link",
  )!;
  await act(async () => copy.click());
  expect(writeText).toHaveBeenCalledWith("https://example.test/sign-up?ref=abc");
  expect(dialog.textContent).toContain("Copied");
});

it("offers the invite from the More menu on a narrow screen", async () => {
  billing.status = { referral: { url: "https://example.test/sign-up?ref=abc", rewards: 2 } };
  renderHeader();
  expect(document.body.textContent).not.toContain("Invite a friend");
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
  const panel = document.querySelector('[data-testid="header-more-panel"]')!;
  const invite = [...panel.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Invite a friend"),
  )!;
  act(() => invite.click());
  await vi.waitFor(() =>
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Give a friend 2 weeks free",
    ),
  );
});

it("shows usage as a row in the More menu on a phone, not as the desktop popover", async () => {
  window.innerWidth = 390;
  renderHeader();
  await act(() => vi.dynamicImportSettled());
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
  await vi.waitFor(() =>
    expect(document.querySelector('[data-testid="mobile-usage-row"]')).not.toBeNull(),
  );
  expect(sessionUsageCalls).toHaveLength(0);
});

it("auto-opens MeetingsDialog on calendar OAuth return even while the desktop Meetings button is hidden", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/app/bot-1?${MEETING_CALENDAR_RETURN_PARAM}=1`]}>
        <Routes>
          <Route
            path="/app/:botId"
            element={
              <ChatHeader
                inGroup={false}
                active={{ id: "bot-1", name: "Helper", color: BOT_COLORS[0] } as Bot}
                activeGroup={undefined}
                activeSnapshot={null}
                panelOpen={false}
                onOpenNavigation={() => undefined}
                onTogglePanel={() => undefined}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(() => vi.dynamicImportSettled());
  expect(container.querySelector('[aria-label="Meetings"]')).toBeNull();
  const dialog = container.querySelector('[data-testid="meetings-dialog"]');
  expect(dialog).not.toBeNull();
  expect(dialog?.getAttribute("data-show-calendar")).toBe("true");
});

it.each([false, true])(
  "opens the calendar on Back with Meetings already open: %s",
  async (alreadyOpen) => {
    i18n.load("en", {});
    i18n.activate("en");
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    let navigate!: ReturnType<typeof useNavigate>;
    function Chat() {
      navigate = useNavigate();
      return (
        <ChatHeader
          inGroup={false}
          active={{ id: "bot-1", name: "Helper", color: BOT_COLORS[0] } as Bot}
          activeGroup={undefined}
          activeSnapshot={null}
          panelOpen={false}
          onOpenNavigation={() => undefined}
          onTogglePanel={() => undefined}
        />
      );
    }
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/app/bot-1?meeting-calendar=1", "/app/bot-1"]}>
            <Routes>
              <Route path="/app/:botId" element={<Chat />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    const dialog = () => container.querySelector('[data-testid="meetings-dialog"]');
    expect(dialog()).toBeNull();
    if (alreadyOpen) {
      // The desktop header has no Meetings button; the More menu opens them.
      act(() => container.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
      const panel = document.querySelector('[data-testid="header-more-panel"]')!;
      const meetings = [...panel.querySelectorAll("button")].find(
        (button) => button.textContent === "Meetings",
      )!;
      await act(async () => meetings.click());
      await act(() => vi.dynamicImportSettled());
      expect(dialog()?.getAttribute("data-show-calendar")).toBe("false");
    }
    await act(async () => navigate(-1));
    await act(() => vi.dynamicImportSettled());
    expect(dialog()?.getAttribute("data-show-calendar")).toBe("true");
  },
);
