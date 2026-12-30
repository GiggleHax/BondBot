type DictationStatus = "idle" | "listening" | "transcribing";

interface DictationActivitySource {
  readonly state: { status: DictationStatus };
  readonly recordingOrStarting: boolean;
  subscribe(listener: (snapshot: { status: DictationStatus }) => void): () => void;
  stop(reason?: "cancel" | "submit"): void;
}

let source: DictationActivitySource | null = null;
const pendingSubscribers = new Set<(snapshot: { status: DictationStatus }) => void>();
const activeUnsubs = new Map<(snapshot: { status: DictationStatus }) => void, () => void>();

export function registerDictationActivity(next: DictationActivitySource): void {
  source = next;
  for (const listener of pendingSubscribers) {
    if (!activeUnsubs.has(listener)) {
      activeUnsubs.set(listener, next.subscribe(listener));
    }
  }
}

export function isDictationActive(): boolean {
  return source ? source.state.status !== "idle" : false;
}

export function isDictationRecordingOrStarting(): boolean {
  return source ? source.recordingOrStarting : false;
}

export function subscribeDictationActivity(
  listener: (snapshot: { status: DictationStatus }) => void,
): () => void {
  pendingSubscribers.add(listener);
  if (source) {
    activeUnsubs.set(listener, source.subscribe(listener));
  }
  return () => {
    pendingSubscribers.delete(listener);
    const unsub = activeUnsubs.get(listener);
    if (unsub) {
      activeUnsubs.delete(listener);
      unsub();
    }
  };
}

export function stopDictationIfLoaded(reason: "cancel" | "submit" = "cancel"): void {
  source?.stop(reason);
}
