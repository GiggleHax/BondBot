// @vitest-environment jsdom
import type { BondbotUpdateAvailability, BondbotUpdateJob } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectionMonitor } from "../../lib/connection-status";
import { BondbotUpdateProvider, useBondbotUpdate } from "./BondbotUpdateProvider";

const { progress, status } = vi.hoisted(() => ({
  progress: vi.fn<() => Promise<BondbotUpdateJob>>(),
  status: vi.fn<() => Promise<Partial<BondbotUpdateAvailability>>>(),
}));
vi.mock("../../lib/query/query", () => ({
  useQueryUserId: () => "user-1",
  useSave: () => ({ run: vi.fn(), reset: vi.fn(), pending: false, error: null }),
  useSpaceQueries: () => ({
    bondbotUpdate: {
      status: {
        queryKey: () => ["status"],
        queryOptions: () => ({
          queryKey: ["status"],
          queryFn: status,
        }),
      },
      progress: { queryOptions: () => ({ queryKey: ["progress"], queryFn: progress }) },
    },
  }),
}));

const job = (patch: Partial<BondbotUpdateJob>) =>
  ({ running: true, phase: "restarting", progress: 94, ...patch }) as BondbotUpdateJob;

beforeEach(() => {
  progress.mockReset();
  status.mockReset().mockResolvedValue({ canManage: true, canApply: true, updateAvailable: true });
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps asking while the server restarts, then reloads once the update has finished", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  progress
    .mockResolvedValueOnce(job({}))
    .mockRejectedValueOnce(new Error("restarting"))
    .mockResolvedValue(job({ running: false, phase: "succeeded", progress: 100 }));
  let phase: string | undefined;
  function Probe() {
    phase = useBondbotUpdate()?.job?.phase;
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <BondbotUpdateProvider>
          <Probe />
        </BondbotUpdateProvider>
      </QueryClientProvider>,
    ),
  );
  // A page loaded mid-update picks the running job up.
  await act(async () => vi.advanceTimersByTimeAsync(10));
  expect(phase).toBe("restarting");
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(phase).toBe("reconnecting");
  // The next try waits longer after a failure.
  await act(async () => vi.advanceTimersByTimeAsync(2_000));
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(reload).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
});

it.each([
  { serverUiVersion: "0.28.1", showUpdate: true },
  { serverUiVersion: "0.28.2", showUpdate: false },
  { serverUiVersion: "0.28.10", showUpdate: false },
])(
  "shows failed update: $showUpdate after reconnecting at $serverUiVersion with an older tab",
  async ({ serverUiVersion, showUpdate }) => {
    const oldStatus = {
      canManage: true,
      canApply: true,
      updateAvailable: true,
      currentUiVersion: "0.27.2",
      currentApiVersion: "1.30.2",
      latestUiVersion: "0.28.2",
      latestApiVersion: "1.30.2",
      serverUiVersion: "0.28.1",
    };
    status.mockResolvedValue(oldStatus);
    progress
      .mockResolvedValueOnce(job({ targetUiVersion: "0.28.2" }))
      .mockResolvedValue(job({ running: false, phase: "failed", targetUiVersion: "0.28.2" }));
    let view: ReturnType<typeof useBondbotUpdate> = null;
    function Probe() {
      view = useBondbotUpdate();
      return null;
    }
    const client = new QueryClient();
    const root = createRoot(document.createElement("div"));
    connectionMonitor.streamOpened();
    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <BondbotUpdateProvider>
              <Probe />
            </BondbotUpdateProvider>
          </QueryClientProvider>,
        ),
      );
      await act(async () => vi.advanceTimersByTimeAsync(10));
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(view).toMatchObject({ showUpdate: true, job: { phase: "failed" } });
      status.mockResolvedValue({ ...oldStatus, serverUiVersion });
      await act(async () => {
        connectionMonitor.streamClosed();
        connectionMonitor.streamOpened();
      });
      await act(async () => vi.advanceTimersByTimeAsync(10));
      expect(view).toMatchObject({
        showUpdate,
        job: showUpdate ? { phase: "failed" } : null,
      });
    } finally {
      await act(async () => root.unmount());
      connectionMonitor.streamClosed();
      client.clear();
    }
  },
);
