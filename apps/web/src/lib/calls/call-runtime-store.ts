import { useSyncExternalStore } from "react";
import { registerCallRuntimeHooks, setActiveCall } from "./call-runtime-hooks.js";
import type { CallState, StartCallOptions } from "./call-state.js";
import { isDictationActive, stopDictationIfLoaded } from "./dictation-activity.js";
import { publishSignedInUser, watchOtherTabs } from "./signed-in-user.js";

interface CallEngineHandlers {
  endCallSignedOut: () => void;
  endCallBeforeSignOut: () => Promise<void>;
  setCallMinimized: (minimized: boolean) => void;
}

let state: CallState | null = null;
const watchers = new Set<() => void>();
/** The signed-in user this page belongs to; undefined until the session first resolves. */
let identity: string | null | undefined;
/** The page is being left for a new session: an answer arriving before it unloads starts nothing. */
let leaving = false;
/** Set once the session changed under this page; a pending sign-out then reloads instead. */
let sessionChangedHere = false;
let engine: CallEngineHandlers | null = null;

export function registerCallEngine(handlers: CallEngineHandlers): void {
  engine = handlers;
}

export function subscribe(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export function getSnapshot(): CallState | null {
  return state;
}

export function setCallSnapshot(next: CallState | null): void {
  state = next;
  setActiveCall(next !== null);
  for (const watcher of [...watchers]) watcher();
}

export function useCallSession(): CallState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function getCallIdentity(): string | null | undefined {
  return identity;
}

export function sessionChangedUnderPage(): boolean {
  return sessionChangedHere;
}

/** The page is being left for a new session: nothing more may be sent for the old one. */
export function isLeavingSession(): boolean {
  return leaving;
}

export function setLeavingSession(value: boolean): void {
  leaving = value;
}

function reloadForNewSession(): void {
  if (engine) {
    engine.endCallSignedOut();
  } else {
    stopDictationIfLoaded("cancel");
  }
  // A sign-out still waiting to send must not send it with the new session's cookie.
  sessionChangedHere = true;
  // Already leaving, for example signing out: that page load is fresh too.
  if (leaving) return;
  leaving = true;
  window.location.reload();
}

/** A call belongs to the signed-in user: when that user changes or signs out, the page reloads. */
export function syncCallIdentity(userId: string | null): void {
  const previous = identity;
  if (previous === userId) return;
  identity = userId;
  publishSignedInUser(userId);
  if (typeof previous === "string") reloadForNewSession();
  else if (userId !== null) watchOtherTabs(() => identity, reloadForNewSession);
}

/** This page signed out and leaves on its own: other tabs reload, this one does not. */
export function forgetSignedInUser(): void {
  identity = null;
  publishSignedInUser(null);
}

/** Starts a call, loading the full call engine chunk lazily on first call. */
export function startCallLazy(options: StartCallOptions): void {
  if (leaving) return;
  void import("./call-session.js").then((module) => module.startCall(options));
}

export function setCallMinimizedLazy(minimized: boolean): void {
  engine?.setCallMinimized(minimized);
}

export async function endCallBeforeSignOutLazy(): Promise<void> {
  if (engine) {
    await engine.endCallBeforeSignOut();
    return;
  }
  leaving = true;
  stopDictationIfLoaded("cancel");
}

// Works before the call engine loads, so entry modules get identity and sign-out handling at once.
registerCallRuntimeHooks({
  syncCallIdentity,
  endCallBeforeSignOut: endCallBeforeSignOutLazy,
  forgetSignedInUser,
  sessionChangedUnderPage,
  // `call-activity` replaces this with its own check, which also knows meetings, once it loads.
  voiceWorkInProgress: () => state !== null || isDictationActive(),
});
