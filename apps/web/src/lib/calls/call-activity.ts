import { ClientError } from "@rakazo/core";
import { registerCallRuntimeHooks } from "./call-runtime-hooks";
import { getSnapshot, subscribe } from "./call-runtime-store";
import {
  isDictationActive,
  isDictationRecordingOrStarting,
  subscribeDictationActivity,
} from "./dictation-activity";

let answering = 0;
let meeting: (() => void) | undefined;

export function beginMeetingCapture(interrupt: () => void, signal: AbortSignal) {
  if (callOrMeetingActive() || isDictationRecordingOrStarting())
    throw new ClientError("CONFLICT", "Microphone in use", "MICROPHONE_BUSY");
  meeting = interrupt;
  const unsubscribe = subscribe(() => {
    if (getSnapshot()) interrupt();
  });
  const stopListening = subscribeDictationActivity(({ status }) => {
    if (status === "listening") interrupt();
  });
  signal.addEventListener(
    "abort",
    () => {
      unsubscribe();
      stopListening();
      if (meeting === interrupt) meeting = undefined;
    },
    { once: true },
  );
}

function callOrMeetingActive() {
  return Boolean(meeting) || answering > 0 || getSnapshot() !== null;
}

export function voiceWorkInProgress(): boolean {
  return callOrMeetingActive() || isDictationActive();
}

// An answer can commit on the server before the local call session exists.
export function beginCallAnswer() {
  answering++;
  meeting?.();
  return () => {
    answering--;
  };
}

registerCallRuntimeHooks({ voiceWorkInProgress });
