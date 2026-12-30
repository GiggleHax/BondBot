import type { SpeechSnapshot } from "./tts.js";

interface SpeakerSource {
  subscribe(fn: (snapshot: SpeechSnapshot) => void): () => void;
  stop(): void;
}

const IDLE: SpeechSnapshot = { status: "idle" };
let activeSpeaker: SpeakerSource | null = null;
const pendingListeners = new Set<(snapshot: SpeechSnapshot) => void>();
const activeUnsubs = new Map<(snapshot: SpeechSnapshot) => void, () => void>();

export function registerSpeaker(speaker: SpeakerSource): void {
  activeSpeaker = speaker;
  for (const listener of pendingListeners) {
    if (!activeUnsubs.has(listener)) {
      activeUnsubs.set(listener, speaker.subscribe(listener));
    }
  }
}

export function subscribeSpeaker(listener: (snapshot: SpeechSnapshot) => void): () => void {
  pendingListeners.add(listener);
  if (activeSpeaker) {
    activeUnsubs.set(listener, activeSpeaker.subscribe(listener));
  } else {
    listener(IDLE);
  }
  return () => {
    pendingListeners.delete(listener);
    const unsub = activeUnsubs.get(listener);
    if (unsub) {
      activeUnsubs.delete(listener);
      unsub();
    }
  };
}

export function stopSpeakerIfLoaded(): void {
  activeSpeaker?.stop();
}
