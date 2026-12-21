import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { BondbotUpdateAvailability, BondbotUpdateJob } from "@rakazo/contracts";
import { compareBondbotSemver, isBondbotVersionNewer } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BONDBOT_VERSION } from "../../lib/bondbot-version";
import { connectionMonitor } from "../../lib/connection-status";
import {
  bondbotPendingUpdateFromPreference,
  bondbotSkippedVersionPreference,
  isUpstreamNoticeDismissed,
  rakazoUpstreamDismissedPreference,
} from "../../lib/preferences/bondbot-update-pref";
import { useQueryUserId, useSave, useSpaceQueries } from "../../lib/query/query";
import { errorCode } from "../../lib/query/user-error";
import { useEventListener } from "../../lib/use-event-listener";

export interface BondbotUpdateContextValue {
  availability: BondbotUpdateAvailability | null;
  job: BondbotUpdateJob | null;
  /** True while an update that has not been skipped is offered, or one is under way. */
  showUpdate: boolean;
  /** True when the Rakazo upstream base has moved significantly ahead and has not been dismissed. */
  showUpstreamNotice: boolean;
  /** True when a version update is offered (even if already started). */
  canOpenPopover: boolean;
  /** True when the server already updated past this tab's loaded version and a reload is needed. */
  clientNeedsReload?: boolean;
  isUpdating: boolean;
  reconnecting: boolean;
  reloading: boolean;
  applyPending: boolean;
  applyError: string | null;
  checking: boolean;
  skippedVersion: string | null;
  checkNow: () => Promise<void>;
  startUpdate: () => void;
  skipCurrentUpdate: () => void;
  dismissReloadNotice?: () => void;
  dismissUpstreamNotice: () => void;
  reloadApp: () => void;
}

export const BondbotUpdateContext = createContext<BondbotUpdateContextValue | null>(null);

export function useBondbotUpdate(): BondbotUpdateContextValue | null {
  return useContext(BondbotUpdateContext);
}

const PROGRESS_POLL_INTERVAL_MS = 1_000;
/** How often an idle window checks if another client or background schedule started an update. */
const BACKGROUND_SYNC_INTERVAL_MS = 15_000;
const UPDATE_BROADCAST_CHANNEL = "bondbot-update";
/** While the API is away, each retry waits longer, up to this. */
const RECONNECT_MAX_DELAY_MS = 15_000;
/** About twenty minutes of retries before the screen stops waiting. */
const RECONNECT_MAX_ATTEMPTS = 90;
const RELOAD_DELAY_MS = 650;

function broadcastUpdateStarted(startedJob: BondbotUpdateJob) {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(UPDATE_BROADCAST_CHANNEL);
    channel.postMessage({ type: "started", job: startedJob });
    channel.close();
  } catch {
    // Same-origin broadcast is best-effort; cross-app sync uses server progress polling.
  }
}

export function BondbotUpdateProvider({ children }: { children: ReactNode }) {
  const userId = useQueryUserId();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const skippedVersion = bondbotSkippedVersionPreference.use();
  const dismissedUpstream = rakazoUpstreamDismissedPreference.use();
  const statusQueryKey = queries.bondbotUpdate.status.queryKey({
    input: { uiVersion: BONDBOT_VERSION },
  });

  const [checking, setChecking] = useState(false);
  const [job, setJob] = useState<BondbotUpdateJob | null>(null);
  const [pollingProgress, setPollingProgress] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [progressTick, setProgressTick] = useState<object | null>(null);
  const [backgroundSyncTick, setBackgroundSyncTick] = useState<object | null>(() => ({}));
  const [reloadDismissedVersion, setReloadDismissedVersion] = useState<string | null>(null);
  const reconnectAttempts = useRef(0);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const syncedSucceededJobIdRef = useRef<string | null>(null);
  const pollingProgressRef = useRef(false);
  const reloadingRef = useRef(false);
  const jobRef = useRef<BondbotUpdateJob | null>(null);
  pollingProgressRef.current = pollingProgress;
  reloadingRef.current = reloading;
  jobRef.current = job;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const statusQuery = useQuery({
    ...queries.bondbotUpdate.status.queryOptions({
      input: { uiVersion: BONDBOT_VERSION },
    }),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const status = statusQuery.data ?? null;
  const failed = job?.phase === "failed";
  const recovered = Boolean(status && failed && reachedUpdateTarget(status, job));
  // Always judge update availability by the server's deployed version so an open desktop window or
  // older tab never offers to re-install an update that another client already finished.
  const serverHasUpdate = status
    ? status.serverUiVersion
      ? isBondbotVersionNewer({
          ...status,
          currentUiVersion: status.serverUiVersion,
        })
      : status.updateAvailable
    : false;
  const availability = status
    ? status.serverUiVersion
      ? {
          ...status,
          updateAvailable: status.updateAvailable && serverHasUpdate,
        }
      : status
    : null;
  const targetVersion = availability?.latestUiVersion ?? availability?.latestApiVersion ?? null;
  const updateAvailable = Boolean(availability?.canManage && availability.updateAvailable);
  const isSkipped = Boolean(targetVersion && skippedVersion && targetVersion === skippedVersion);
  const isUpdating = Boolean(job?.running || reconnecting);
  const serverUiVersion = status?.serverUiVersion ?? null;
  const clientNeedsReload = Boolean(
    availability?.canManage &&
      serverUiVersion &&
      compareBondbotSemver(serverUiVersion, BONDBOT_VERSION) > 0 &&
      !availability.updateAvailable &&
      !isUpdating &&
      !reloading &&
      reloadDismissedVersion !== serverUiVersion,
  );
  const showUpdate = Boolean(
    (updateAvailable && !isSkipped) ||
      (failed && !recovered && availability?.canManage) ||
      isUpdating ||
      reloading,
  );

  const refetchStatus = statusQuery.refetch;
  useEffect(() => {
    if (!userId || !failed || recovered) return;
    return connectionMonitor.subscribeReconnect(() => {
      void refetchStatus({ cancelRefetch: false });
    });
  }, [failed, recovered, refetchStatus, userId]);
  const showUpstreamNotice = Boolean(
    availability?.canManage &&
      availability.upstream?.significant &&
      !isUpstreamNoticeDismissed(availability.upstream, dismissedUpstream),
  );
  const canOpenPopover = Boolean(availability?.canManage || isUpdating);

  const follow = useCallback(() => {
    setPollingProgress(true);
    setProgressTick({});
  }, []);

  const readProgress = useCallback(() => {
    return queryClient.fetchQuery({
      ...queries.bondbotUpdate.progress.queryOptions(),
      staleTime: 0,
      retry: false,
    });
  }, [queries.bondbotUpdate.progress, queryClient]);

  const checkNowInternal = useCallback(
    async (force = true) => {
      if (!userId) return;
      setChecking(true);
      try {
        const fresh = await queryClient.fetchQuery({
          ...queries.bondbotUpdate.status.queryOptions({
            input: { force, uiVersion: BONDBOT_VERSION },
          }),
          staleTime: 0,
        });
        // Into the query itself, so a later refetch (window focus) can still replace it.
        queryClient.setQueryData(statusQueryKey, fresh);
      } catch {
        // Handled gracefully in popover if manual check fails.
      } finally {
        if (mountedRef.current) setChecking(false);
      }
    },
    [queries.bondbotUpdate.status, queryClient, statusQueryKey, userId],
  );

  const canManage = Boolean(availability?.canManage);

  const applySave = useSave<string | undefined, BondbotUpdateJob>({
    save: (expectedVersion, rpc) => rpc.bondbotUpdate.apply({ expectedVersion }),
    onSaved: (startedJob) => {
      setJob(startedJob);
      if (startedJob.running) {
        follow();
        broadcastUpdateStarted(startedJob);
      } else if (startedJob.phase === "succeeded" && !startedJob.restartRequired) {
        setReloading(true);
      } else if (startedJob.phase === "succeeded" && startedJob.restartRequired) {
        void checkNowInternal(false);
      }
    },
    onFailed: (error) => {
      if (errorCode(error) === "BONDBOT_UPDATE_BUSY") {
        void syncRunningProgressRef.current();
      }
    },
  });
  const resetApplyError = applySave.reset;

  const syncRunningProgress = useCallback(async () => {
    if (
      !canManage ||
      pollingProgressRef.current ||
      reloadingRef.current ||
      syncInFlightRef.current
    ) {
      return;
    }
    syncInFlightRef.current = true;
    try {
      const running = await bestEffort("follow a running BondBot update", readProgress());
      if (!mountedRef.current || !running || pollingProgressRef.current || reloadingRef.current) {
        return;
      }
      if (running.running) {
        resetApplyError();
        setJob(running);
        follow();
        return;
      }
      if (
        running.phase === "succeeded" &&
        (!jobRef.current || jobRef.current.phase === "failed") &&
        syncedSucceededJobIdRef.current !== running.jobId
      ) {
        syncedSucceededJobIdRef.current = running.jobId;
        if (jobRef.current?.phase === "failed") setJob(null);
        await checkNowInternal(false);
      }
    } finally {
      syncInFlightRef.current = false;
    }
  }, [canManage, checkNowInternal, follow, readProgress, resetApplyError]);
  const syncRunningProgressRef = useRef(syncRunningProgress);
  syncRunningProgressRef.current = syncRunningProgress;

  // Pick up an update started before this page loaded, in another browser tab, in the desktop app,
  // or by the server's scheduled updater.
  useEffect(() => {
    if (!canManage) return;
    void syncRunningProgress();
  }, [canManage, syncRunningProgress]);

  const syncIfVisible = useCallback(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    void syncRunningProgress();
  }, [syncRunningProgress]);

  useEventListener(
    canManage && typeof window !== "undefined" ? window : null,
    "focus",
    syncIfVisible,
  );
  useEventListener(
    canManage && typeof document !== "undefined" ? document : null,
    "visibilitychange",
    syncIfVisible,
  );

  useEffect(() => {
    if (!canManage || typeof window === "undefined") return;
    const stopReconnect = connectionMonitor.subscribeReconnect(() => {
      void syncRunningProgress();
      void refetchStatus({ cancelRefetch: false });
    });
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(UPDATE_BROADCAST_CHANNEL);
        channel.onmessage = (event) => {
          const payload = event.data as { type?: unknown; job?: BondbotUpdateJob } | null;
          if (payload?.type !== "started") return;
          if (payload.job?.running && !pollingProgressRef.current && !reloadingRef.current) {
            resetApplyError();
            setJob(payload.job);
            follow();
          } else {
            void syncRunningProgress();
          }
        };
      } catch {
        channel = null;
      }
    }
    return () => {
      stopReconnect();
      channel?.close();
    };
  }, [canManage, follow, refetchStatus, resetApplyError, syncRunningProgress]);

  useTimeout(
    () => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        void syncRunningProgress();
      }
      setBackgroundSyncTick({});
    },
    canManage &&
      updateAvailable &&
      !isSkipped &&
      !pollingProgress &&
      !reloading &&
      !job?.running &&
      !failed &&
      backgroundSyncTick
      ? BACKGROUND_SYNC_INTERVAL_MS
      : null,
    backgroundSyncTick,
  );

  useTimeout(
    () => {
      void pollJobProgress();
    },
    pollingProgress && progressTick
      ? Math.min(RECONNECT_MAX_DELAY_MS, PROGRESS_POLL_INTERVAL_MS * 2 ** reconnectAttempts.current)
      : null,
    progressTick,
  );

  useTimeout(
    () => {
      bondbotPendingUpdateFromPreference.set(BONDBOT_VERSION);
      window.location.reload();
    },
    reloading ? RELOAD_DELAY_MS : null,
    reloading,
  );

  async function pollJobProgress() {
    let next: BondbotUpdateJob;
    try {
      next = await readProgress();
    } catch (error) {
      // The API drops while the services swap over. Keep asking, less often each time, until it
      // answers: the update's own record then says whether it finished. A refusal will not change.
      const code = errorCode(error);
      reconnectAttempts.current += 1;
      if (
        code === "FORBIDDEN" ||
        code === "UNAUTHORIZED" ||
        reconnectAttempts.current > RECONNECT_MAX_ATTEMPTS
      ) {
        const authError = code === "FORBIDDEN" || code === "UNAUTHORIZED";
        reconnectAttempts.current = 0;
        setPollingProgress(false);
        setReconnecting(false);
        setJob((prev) =>
          prev
            ? {
                ...prev,
                running: false,
                phase: "failed",
                message: authError
                  ? "Lost permission to check update progress"
                  : "Timed out waiting for BondBot to come back",
                error:
                  prev.error ??
                  (authError
                    ? "Sign in again and refresh to check the update status."
                    : "BondBot did not respond in time. Refresh the page or check the server logs."),
              }
            : prev,
        );
        return;
      }
      setReconnecting(true);
      setJob((prev) =>
        prev
          ? {
              ...prev,
              phase: "reconnecting",
              progress: Math.max(prev.progress, 94),
              message: "Waiting for BondBot to come back",
              detail: null,
            }
          : prev,
      );
      setProgressTick({});
      return;
    }
    reconnectAttempts.current = 0;
    setReconnecting(false);
    // A restarted updater has no record of the job; the new version then speaks for itself.
    if (next.phase === "idle" && jobRef.current) {
      setPollingProgress(false);
      setReloading(true);
      return;
    }
    setJob(next);
    if (next.running) {
      setProgressTick({});
      return;
    }
    setPollingProgress(false);
    if (next.phase === "succeeded" && !next.restartRequired) {
      setReloading(true);
    } else {
      await bestEffort("refresh BondBot update status", checkNowInternal(false));
    }
  }

  function startUpdate() {
    if (
      !availability?.updateAvailable ||
      !availability.canApply ||
      isUpdating ||
      applySave.pending ||
      startingRef.current
    ) {
      return;
    }
    startingRef.current = true;
    applySave.reset();
    bondbotSkippedVersionPreference.set(null);
    bondbotPendingUpdateFromPreference.set(BONDBOT_VERSION);
    void (async () => {
      try {
        const current = await bestEffort("check running BondBot update", readProgress());
        if (!mountedRef.current) return;
        if (current?.running) {
          setJob(current);
          follow();
          broadcastUpdateStarted(current);
          return;
        }
        if (
          current?.phase === "succeeded" &&
          !current.restartRequired &&
          targetVersion &&
          (current.targetUiVersion === targetVersion || current.targetApiVersion === targetVersion)
        ) {
          await checkNowInternal(false);
          return;
        }
        void applySave.run(targetVersion ?? undefined);
      } finally {
        startingRef.current = false;
      }
    })();
  }

  function skipCurrentUpdate() {
    if (targetVersion) {
      bondbotSkippedVersionPreference.set(targetVersion);
    }
    if (!job?.running) setJob(null);
  }

  function dismissReloadNotice() {
    if (serverUiVersion) {
      setReloadDismissedVersion(serverUiVersion);
    }
  }

  function dismissUpstreamNotice() {
    const upstream = availability?.upstream;
    if (!upstream) return;
    rakazoUpstreamDismissedPreference.set({
      baseCommit: upstream.baseCommit,
      aheadBy: upstream.aheadBy,
      latestVersion: upstream.latestVersion,
    });
  }

  function reloadApp() {
    bondbotPendingUpdateFromPreference.set(BONDBOT_VERSION);
    window.location.reload();
  }

  const visibleJob = recovered ? null : job;
  const applyPending = applySave.pending;
  const applyError = applySave.error?.message ?? null;
  const actionsRef = useRef({
    checkNow: () => checkNowInternal(true),
    startUpdate,
    skipCurrentUpdate,
    dismissReloadNotice,
    dismissUpstreamNotice,
    reloadApp,
  });
  actionsRef.current = {
    checkNow: () => checkNowInternal(true),
    startUpdate,
    skipCurrentUpdate,
    dismissReloadNotice,
    dismissUpstreamNotice,
    reloadApp,
  };
  const stableActions = useMemo(
    () => ({
      checkNow: () => actionsRef.current.checkNow(),
      startUpdate: () => actionsRef.current.startUpdate(),
      skipCurrentUpdate: () => actionsRef.current.skipCurrentUpdate(),
      dismissReloadNotice: () => actionsRef.current.dismissReloadNotice(),
      dismissUpstreamNotice: () => actionsRef.current.dismissUpstreamNotice(),
      reloadApp: () => actionsRef.current.reloadApp(),
    }),
    [],
  );
  const contextValue = useMemo<BondbotUpdateContextValue>(
    () => ({
      availability,
      job: visibleJob,
      showUpdate,
      showUpstreamNotice,
      canOpenPopover,
      clientNeedsReload,
      isUpdating,
      reconnecting,
      reloading,
      applyPending,
      applyError,
      checking,
      skippedVersion,
      ...stableActions,
    }),
    [
      availability,
      visibleJob,
      showUpdate,
      showUpstreamNotice,
      canOpenPopover,
      clientNeedsReload,
      isUpdating,
      reconnecting,
      reloading,
      applyPending,
      applyError,
      checking,
      skippedVersion,
      stableActions,
    ],
  );

  return (
    <BondbotUpdateContext.Provider value={contextValue}>{children}</BondbotUpdateContext.Provider>
  );
}

function reachedUpdateTarget(status: BondbotUpdateAvailability, job: BondbotUpdateJob): boolean {
  const { targetUiVersion, targetApiVersion } = job;
  if (targetUiVersion) {
    if (
      !status.serverUiVersion ||
      compareBondbotSemver(status.serverUiVersion, targetUiVersion) < 0
    ) {
      return false;
    }
  }
  if (targetApiVersion) {
    return compareBondbotSemver(status.currentApiVersion, targetApiVersion) >= 0;
  }
  return Boolean(targetUiVersion);
}
