// @vitest-environment jsdom
import type { ComputerUpdate } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { computerUpdates } from "../../lib/computers/computer-updates";
import { useComputerUpdateWatch } from "./use-computer-update-watch";

const computer = vi.hoisted(() => ({ updates: vi.fn() }));
vi.mock("../../lib/query/rpc", () => ({
  rpc: { computer },
  selectedSpaceId: () => null,
  SPACE_SELECTED_EVENT: "space-selected",
}));

const running = {
  id: "update-1",
  botId: "bot-1",
  name: "Ada",
  mode: "dedicated",
  action: "update",
  status: "running",
  stage: "recreating",
} as ComputerUpdate;

function Watch({ onCompleted }: { onCompleted: () => void }) {
  useComputerUpdateWatch(onCompleted);
  return null;
}

const root = createRoot(document.createElement("div"));
afterEach(() => act(() => root.unmount()));

it("reports a finished update once it leaves the list", async () => {
  computer.updates.mockResolvedValue([running]);
  const onCompleted = vi.fn();
  await act(() => root.render(<Watch onCompleted={onCompleted} />));
  await vi.waitFor(() => expect(computerUpdates.getSnapshot().updates).toEqual([running]));
  expect(onCompleted).not.toHaveBeenCalled();

  computer.updates.mockResolvedValue([]);
  await act(async () => computerUpdates.signalled());
  await vi.waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
});
