// @vitest-environment jsdom
import type { ComputerEvent, ComputerUpdate } from "@rakazo/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { computerUpdates } from "../../../lib/computers/computer-updates";
import { createQueryRoot as createRoot } from "../../../lib/query/query-root.test-support";
import { ComputerLogDrawer } from "./ComputerLogDrawer";

vi.mock("@rakazo/ui-web", () => ({
  Button: (props: ComponentProps<"button">) => <button {...props} />,
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children, ...props }: ComponentProps<"div">) => (
    <div {...props}>{children}</div>
  ),
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  AlertDialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="alertdialog">{children}</div> : null,
  AlertDialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: ReactNode }) => <h3>{children}</h3>,
  AlertDialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  AlertDialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AlertDialogCancel: (props: ComponentProps<"button">) => <button {...props} />,
  AlertDialogAction: ({
    variant: _,
    ...props
  }: ComponentProps<"button"> & { variant?: string }) => <button {...props} />,
  Spinner: () => <span />,
  toast: { error: vi.fn() },
  cn: (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" "),
}));
const computer = vi.hoisted(() => ({
  log: vi.fn(),
  updates: vi.fn(),
  recover: vi.fn(),
  dismissUpdate: vi.fn(),
}));
vi.mock("../../../lib/query/rpc", () => {
  const rpc = { computer };
  return {
    rpc,
    rpcForSpace: () => rpc,
    createSpaceRpc: () => rpc,
    selectedSpaceId: () => null,
    SPACE_SELECTED_EVENT: "space-selected",
  };
});

let sequence = 0;
const event = (
  operationId: string,
  kind: ComputerEvent["kind"],
  at: string,
  extra: Partial<ComputerEvent> = {},
): ComputerEvent => ({
  id: `event-${++sequence}`,
  computerId: "computer-1",
  botId: "bot-1",
  name: "Ada",
  mode: "dedicated",
  operationId,
  kind,
  action: kind === "started" ? "update" : null,
  stage: null,
  reason: null,
  at,
  ...extra,
});
const stages = (operationId: string, ...names: NonNullable<ComputerEvent["stage"]>[]) =>
  names.map((stage, index) =>
    event(operationId, "stage_entered", `2026-12-15T10:00:0${index + 1}.000Z`, { stage }),
  );
const failedUpdate = [
  event("update-1", "started", "2026-12-15T10:00:00.000Z"),
  ...stages("update-1", "preparing", "saving", "recreating"),
  event("update-1", "failed", "2026-12-15T10:00:09.000Z", {
    stage: "recreating",
    reason: "host_firewall",
  }),
].reverse();
const runningUpdate = [
  event("update-2", "started", "2026-12-15T10:00:00.000Z"),
  ...stages("update-2", "preparing", "saving", "recreating"),
].reverse();
const update = (id: string, status: ComputerUpdate["status"]): ComputerUpdate => ({
  id,
  botId: "bot-1",
  name: "Ada",
  mode: "dedicated",
  action: "update",
  status,
  stage: "recreating",
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let unwatch: () => void;
beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  unwatch();
  await act(() => root.unmount());
  vi.restoreAllMocks();
});

async function show(events: ComputerEvent[], updates: ComputerUpdate[]) {
  computer.log.mockResolvedValue({
    events,
    nextCursor: null,
    last24h: { restarts: 1, failures: 1 },
  });
  computer.updates.mockResolvedValue(updates);
  unwatch = computerUpdates.watch();
  await vi.waitFor(() => expect(computerUpdates.getSnapshot().updates).toEqual(updates));
  await act(() => root.render(<ComputerLogDrawer open onOpenChange={() => {}} />));
  await vi.waitFor(() => expect(host.textContent).toContain("Ada"));
}
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((item) => item.textContent === label);

it("explains a failed update and restores its last save once confirmed", async () => {
  const start = vi.spyOn(computerUpdates, "start").mockResolvedValue();
  await show(failedUpdate, [update("update-1", "failed")]);
  expect(host.textContent).toContain(
    "The firewall rules were missing on the server, so the computer could not start.",
  );
  await act(async () => button("Restore last save")?.click());
  const confirm = host.querySelector('[role="alertdialog"]');
  expect(confirm?.textContent).toContain("Unsaved work is lost.");
  expect(start).not.toHaveBeenCalled();
  await act(async () => button("Restore")?.click());
  // The third argument sends the start through the client of the Space the log belongs to.
  expect(start).toHaveBeenCalledExactlyOnceWith("bot-1", "recover", expect.any(Function));
  await vi.waitFor(() => expect(host.querySelector('[role="alertdialog"]')).toBeNull());
});

it("offers no actions once the update is no longer failed", async () => {
  await show(failedUpdate, []);
  expect(host.textContent).toContain("The firewall rules were missing");
  expect(button("Restore last save")).toBeUndefined();
  expect(button("Dismiss")).toBeUndefined();
});

it("shows which step a running update is on", async () => {
  await show(runningUpdate, [update("update-2", "running")]);
  expect(host.textContent).toContain("step 3 of 5");
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain(
    "Recreating the computer",
  );
});
