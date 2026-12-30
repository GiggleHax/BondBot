import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { BONDBOT_VERSION } from "../../lib/bondbot-version";
import {
  bondbotLastSeenVersionPreference,
  bondbotPendingUpdateFromPreference,
  desktopLastSeenVersionPreference,
  desktopPendingUpdateFromPreference,
  evaluateVersionChannel,
  hasPriorBondbotLocalState,
  mergePostUpdateRanges,
} from "../../lib/preferences/bondbot-update-pref";
import { useDesktopAppVersion } from "../desktop-updates-context";
import { useBondbotUpdate } from "./bondbot-update-context";

const LazyBondBotUpdatedDialog = lazy(() =>
  import("./BondBotUpdatedDialog").then((mod) => ({
    default: function BondBotUpdatedDialogWithNotes(props: {
      previousVersion: string | null;
      currentVersion: string;
      remoteVersion: string | null;
      remoteSummary: string | null;
      onDismiss: () => void;
    }) {
      const releases = mod.resolveUpdatedReleases({
        previousVersion: props.previousVersion,
        currentVersion: props.currentVersion,
        remoteVersion: props.remoteVersion,
        remoteSummary: props.remoteSummary,
      });
      return <mod.BondBotUpdatedDialog open releases={releases} onDismiss={props.onDismiss} />;
    },
  })),
);

/**
 * Shows the post-update changelog modal once after BondBot (web or desktop) lands on a newer
 * version, and records the acknowledged version when the user dismisses it.
 */
export function BondBotUpdatedPrompt() {
  const update = useBondbotUpdate();
  const desktopVersion = useDesktopAppVersion();
  const lastSeenWeb = bondbotLastSeenVersionPreference.use();
  const pendingWebFrom = bondbotPendingUpdateFromPreference.use();
  const lastSeenDesktop = desktopLastSeenVersionPreference.use();
  const pendingDesktopFrom = desktopPendingUpdateFromPreference.use();
  const [hasPriorState] = useState(() => hasPriorBondbotLocalState());

  const webEval = useMemo(
    () =>
      evaluateVersionChannel({
        current: BONDBOT_VERSION,
        lastSeen: lastSeenWeb,
        pendingFrom: pendingWebFrom,
        hasPriorState,
      }),
    [hasPriorState, lastSeenWeb, pendingWebFrom],
  );

  const desktopEval = useMemo(
    () =>
      evaluateVersionChannel({
        current: desktopVersion,
        lastSeen: lastSeenDesktop,
        pendingFrom: pendingDesktopFrom,
      }),
    [desktopVersion, lastSeenDesktop, pendingDesktopFrom],
  );

  useEffect(() => {
    if (webEval.action === "sync") {
      bondbotLastSeenVersionPreference.set(BONDBOT_VERSION);
      bondbotPendingUpdateFromPreference.set(null);
    }
  }, [webEval]);

  useEffect(() => {
    if (desktopEval.action === "sync" && desktopVersion) {
      desktopLastSeenVersionPreference.set(desktopVersion);
      desktopPendingUpdateFromPreference.set(null);
    }
  }, [desktopEval, desktopVersion]);

  const updateRange = useMemo(
    () => mergePostUpdateRanges([webEval, desktopEval]),
    [webEval, desktopEval],
  );

  if (!updateRange) return null;

  function handleDismiss() {
    bondbotLastSeenVersionPreference.set(BONDBOT_VERSION);
    bondbotPendingUpdateFromPreference.set(null);
    if (desktopVersion) {
      desktopLastSeenVersionPreference.set(desktopVersion);
      desktopPendingUpdateFromPreference.set(null);
    }
  }

  return (
    <Suspense fallback={null}>
      <LazyBondBotUpdatedDialog
        previousVersion={updateRange.previousVersion}
        currentVersion={updateRange.currentVersion}
        remoteVersion={update?.availability?.latestUiVersion ?? null}
        remoteSummary={update?.availability?.changelogSummary ?? null}
        onDismiss={handleDismiss}
      />
    </Suspense>
  );
}
