/** What the BondBot Android app offers the page it shows. Older apps lack the newer members. */
interface AndroidApp {
  appVersion?: () => string;
  checkUpdate?: () => void;
  switchServer?: () => void;
  currentServerUrl?: () => string;
  /** False when the app was built without an update server. Older apps lack it and always have one. */
  updatesEnabled?: () => boolean;
  /** Saves a file in pieces, since a blob link cannot be saved there. */
  begin(name: string, mime: string): string;
  chunk(id: string, base64: string): boolean;
  end(id: string): boolean;
  resetAudio?: () => void;
  prepareRecording?: () => void;
  toast?: (message: string) => void;
}

declare global {
  interface Window {
    BondBotNative?: AndroidApp;
    /** The app calls these: its back gesture, and the answer to an update check. */
    bondbotBack?: () => boolean;
    bondbotUpdateResult?: (status: string, text: string) => void;
  }
}

/** The Android app around this page, or undefined in a browser. */
export function androidApp(): AndroidApp | undefined {
  return typeof window === "undefined" ? undefined : window.BondBotNative;
}
