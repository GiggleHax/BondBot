// @vitest-environment jsdom
import type { BondbotUpdateAvailability, BondbotUpdateJob } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectionMonitor, connectionMonitor } from "../../lib/connection-status";
import type { BondbotUpdateContextValue } from "./BondbotUpdateProvider";
import {
  BondbotUpdateProvider,
  BondbotUpdateRuntimeBridge,
  useBondbotUpdate,
} from "./BondbotUpdateProvider";
import { UpdateProgress } from "./UpdateProgress";

const { apply, progress, resetApply, status } = vi.hoisted(() => ({
  apply: vi.fn(),
  progress: vi.fn<() => Promise<BondbotUpdateJob>>(),
  resetApply: vi.fn(),
  status: vi.fn<() => Promise<Partial<BondbotUpdateAvailability>>>(),
}));
vi.mock("../../lib/query/query", () => ({
  useQueryUserId: () => "user-1",
  useSave: (options?: {
    onSaved?: (saved: BondbotUpdateJob, input: string | undefined) => void;
    onFailed?: (error: Error, input: string | undefined) => void;
  }) => ({
    run: async (input: string | undefined) => {
      try {
        const result = (await apply(input)) as BondbotUpdateJob | undefined;
        if (result) options?.onSaved?.(result, input);
        return result;
      } catch (error) {
        options?.onFailed?.(error as Error, input);
        return undefined;
      }
    },
    reset: resetApply,
    pending: false,
    error: null,
  }),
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
  apply.mockReset();
  resetApply.mockReset();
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
  { serverUiVersion: "0.28.1", showUpdate: true, reconnectBeforeFailure: false },
  { serverUiVersion: "0.28.2", showUpdate: false, reconnectBeforeFailure: false },
  { serverUiVersion: "0.28.10", showUpdate: false, reconnectBeforeFailure: false },
  { serverUiVersion: "0.28.2", showUpdate: false, reconnectBeforeFailure: true },
  {
    serverUiVersion: "0.28.1",
    showUpdate: true,
    reconnectBeforeFailure: false,
    unpublished: true,
  },
  {
    serverUiVersion: "0.28.2",
    showUpdate: false,
    reconnectBeforeFailure: false,
    unpublished: true,
  },
])(
  "shows failed update: $showUpdate at $serverUiVersion with an older tab (early reconnect: $reconnectBeforeFailure)",
  async ({ serverUiVersion, showUpdate, reconnectBeforeFailure, unpublished }) => {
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
      const reconnect = async () => {
        status.mockResolvedValue({
          ...oldStatus,
          serverUiVersion,
          ...(unpublished ? { latestUiVersion: "0.29.0", updateAvailable: false } : {}),
        });
        await act(async () => {
          connectionMonitor.streamClosed();
          connectionMonitor.streamOpened();
        });
      };
      if (reconnectBeforeFailure) await reconnect();
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      if (!reconnectBeforeFailure) {
        expect(view).toMatchObject({ showUpdate: true, job: { phase: "failed" } });
        await reconnect();
      }
      await act(async () => vi.advanceTimersByTimeAsync(10));
      expect(view).toMatchObject({
        showUpdate,
        job: showUpdate ? { phase: "failed" } : null,
      });
      if (unpublished) {
        await act(async () => view?.startUpdate());
        expect(apply).not.toHaveBeenCalled();
      }
    } finally {
      await act(async () => root.unmount());
      connectionMonitor.streamClosed();
      client.clear();
    }
  },
);

it("signals recovery after the browser comes online without any active streams", async () => {
  let online = true;
  const monitor = new ConnectionMonitor({ isOnline: () => online, probe: async () => true });
  const onReconnect = vi.fn();
  const unsubscribe = monitor.subscribeReconnect(onReconnect);
  const stop = monitor.start();
  try {
    await monitor.check();
    expect(onReconnect).not.toHaveBeenCalled();
    online = false;
    window.dispatchEvent(new Event("offline"));
    expect(monitor.getSnapshot()).toMatchObject({ online: false, failures: 0 });
    expect(onReconnect).not.toHaveBeenCalled();
    online = true;
    window.dispatchEvent(new Event("online"));
    await monitor.check();
    expect(onReconnect).toHaveBeenCalledOnce();
    await monitor.check();
    expect(onReconnect).toHaveBeenCalledOnce();
  } finally {
    stop();
    unsubscribe();
  }
});

it("picks up an update started in another window on focus and skips duplicate apply", async () => {
  progress
    .mockResolvedValueOnce(job({ running: false, phase: "idle", progress: 0 }))
    .mockResolvedValueOnce(
      job({ running: true, phase: "building", progress: 45, targetUiVersion: "0.40.0" }),
    )
    .mockResolvedValue(job({ running: true, phase: "building", progress: 50 }));
  status.mockResolvedValue({
    canManage: true,
    canApply: true,
    updateAvailable: true,
    currentUiVersion: "0.39.0",
    serverUiVersion: "0.39.0",
    currentApiVersion: "1.30.2",
    latestUiVersion: "0.40.0",
    latestApiVersion: "1.30.2",
  });
  const view: { current: BondbotUpdateContextValue | null } = { current: null };
  function Probe() {
    view.current = useBondbotUpdate();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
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
    expect(view.current?.isUpdating).toBe(false);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => vi.advanceTimersByTimeAsync(10));
    expect(view.current?.isUpdating).toBe(true);
    expect(view.current?.job?.phase).toBe("building");

    await act(async () => view.current?.startUpdate());
    expect(apply).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("attaches to an in-flight update during startUpdate and on BONDBOT_UPDATE_BUSY", async () => {
  progress
    .mockResolvedValueOnce(job({ running: false, phase: "idle", progress: 0 }))
    .mockResolvedValueOnce(job({ running: false, phase: "idle", progress: 0 }))
    .mockResolvedValueOnce(job({ running: true, phase: "downloading", progress: 15 }))
    .mockResolvedValue(job({ running: true, phase: "downloading", progress: 20 }));
  apply.mockRejectedValueOnce(Object.assign(new Error("busy"), { code: "BONDBOT_UPDATE_BUSY" }));
  status.mockResolvedValue({
    canManage: true,
    canApply: true,
    updateAvailable: true,
    currentUiVersion: "0.39.0",
    serverUiVersion: "0.39.0",
    currentApiVersion: "1.30.2",
    latestUiVersion: "0.40.0",
    latestApiVersion: "1.30.2",
  });
  const view: { current: BondbotUpdateContextValue | null } = { current: null };
  function Probe() {
    view.current = useBondbotUpdate();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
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
    await act(async () => view.current?.startUpdate());
    await act(async () => vi.advanceTimersByTimeAsync(10));
    expect(apply).toHaveBeenCalledOnce();
    expect(view.current?.isUpdating).toBe(true);
    expect(view.current?.job?.phase).toBe("downloading");
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("marks clientNeedsReload instead of offering update when serverUiVersion is already current", async () => {
  progress.mockResolvedValue(job({ running: false, phase: "idle", progress: 0 }));
  status.mockResolvedValue({
    canManage: true,
    canApply: true,
    updateAvailable: true,
    currentUiVersion: "0.38.0",
    serverUiVersion: "99.0.0",
    currentApiVersion: "1.30.2",
    latestUiVersion: "99.0.0",
    latestApiVersion: "1.30.2",
  });
  const view: { current: BondbotUpdateContextValue | null } = { current: null };
  function Probe() {
    view.current = useBondbotUpdate();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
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
    expect(view.current?.availability?.updateAvailable).toBe(false);
    expect(view.current?.showUpdate).toBe(false);
    expect(view.current?.clientNeedsReload).toBe(true);
    await act(async () => view.current?.startUpdate());
    expect(apply).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("does not loop polling when updater retains a previous succeeded job and still applies newer releases", async () => {
  progress.mockResolvedValue(
    job({
      jobId: "job-prev-039",
      running: false,
      phase: "succeeded",
      progress: 100,
      restartRequired: false,
      targetUiVersion: "0.39.0",
    }),
  );
  status.mockResolvedValue({
    canManage: true,
    canApply: true,
    updateAvailable: true,
    currentUiVersion: "0.39.0",
    serverUiVersion: "0.39.0",
    currentApiVersion: "1.41.0",
    latestUiVersion: "0.40.0",
    latestApiVersion: "1.42.0",
  });
  apply.mockResolvedValueOnce(
    job({
      jobId: "job-next-040",
      running: true,
      phase: "downloading",
      progress: 10,
      targetUiVersion: "0.40.0",
    }),
  );
  const view: { current: BondbotUpdateContextValue | null } = { current: null };
  function Probe() {
    view.current = useBondbotUpdate();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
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
    await act(async () => vi.advanceTimersByTimeAsync(100));
    // Initial status + single sync refresh for the succeeded job; must not loop infinitely.
    expect(status.mock.calls.length).toBeLessThanOrEqual(2);
    expect(progress.mock.calls.length).toBeLessThanOrEqual(2);

    // Clicking "Update now" for a newer release (0.40.0 vs prior succeeded 0.39.0) must invoke apply.
    await act(async () => view.current?.startUpdate());
    await act(async () => vi.advanceTimersByTimeAsync(20));
    expect(apply).toHaveBeenCalledWith("0.40.0");
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("marks the job failed and stops updating when progress polling hits an auth error", async () => {
  progress
    .mockResolvedValueOnce(job({ running: true, phase: "restarting", progress: 94 }))
    .mockRejectedValueOnce(Object.assign(new Error("Unauthorized"), { code: "UNAUTHORIZED" }));
  const view: { current: BondbotUpdateContextValue | null } = { current: null };
  function Probe() {
    view.current = useBondbotUpdate();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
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
    expect(view.current?.isUpdating).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(view.current?.isUpdating).toBe(false);
    expect(view.current?.job?.running).toBe(false);
    expect(view.current?.job?.phase).toBe("failed");
    expect(view.current?.job?.error).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it("omits Reloading text in UpdateProgress when restartRequired is true", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <UpdateProgress
          job={job({
            running: false,
            phase: "succeeded",
            progress: 100,
            message: "Update installed.",
            restartRequired: true,
          })}
        />,
      ),
    );
    expect(container.textContent).toContain("Update installed.");
    expect(container.textContent).not.toContain("Reloading.");

    await act(async () =>
      root.render(
        <UpdateProgress
          job={job({
            running: false,
            phase: "succeeded",
            progress: 100,
            message: "Update installed.",
            restartRequired: false,
          })}
        />,
      ),
    );
    expect(container.textContent).toContain("Update installed. Reloading.");
  } finally {
    await act(async () => root.unmount());
  }
});

it("settles once the server reports its version, instead of re-rendering the shell forever", async () => {
  status.mockResolvedValue({
    canManage: true,
    canApply: true,
    updateAvailable: false,
    currentUiVersion: "0.28.2",
    currentApiVersion: "1.30.2",
    latestUiVersion: "0.28.2",
    latestApiVersion: "1.30.2",
    serverUiVersion: "0.28.2",
  });
  progress.mockResolvedValue(job({ running: false, phase: "idle", progress: 0 }));
  let renders = 0;
  // The shell keeps the bridge's value in state, so a new value on every render loops.
  function Shell() {
    const [value, setValue] = useState<BondbotUpdateContextValue | null>(null);
    renders += 1;
    if (renders > 200) throw new Error("the update value never settles");
    return (
      <>
        <BondbotUpdateRuntimeBridge onChange={setValue} />
        {value?.availability?.serverUiVersion}
      </>
    );
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Shell />
      </QueryClientProvider>,
    ),
  );
  await act(async () => vi.advanceTimersByTimeAsync(100));
  expect(container.textContent).toBe("0.28.2");
  expect(renders).toBeLessThan(10);
  expect(progress.mock.calls.length).toBeLessThan(5);
  await act(async () => root.unmount());
});
