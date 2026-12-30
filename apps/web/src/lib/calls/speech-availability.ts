import { secureHttpOrigin } from "@rakazo/contracts/network-host";
import { recognitionLocaleTag, speechLocaleTag } from "@rakazo/core";
import { getActiveUiLocale } from "../locale/i18n.js";
import { desktopBridge } from "../platform/desktop.js";

/**
 * Electron exposes webkitSpeechRecognition without a speech-service key, so
 * recognition fails with `network`. Don't treat that API as available there.
 */
export function electronSpeechHost(): boolean {
  if (typeof window !== "undefined") {
    const host = window as Window & { rakazoDesktop?: unknown };
    if (host.rakazoDesktop) return true;
  }
  if (typeof navigator === "undefined") return false;
  const agent = navigator.userAgent;
  return typeof agent === "string" && agent.includes("Electron");
}

export function audioContextCtor(): (new () => AudioContext) | undefined {
  if (typeof AudioContext === "function") return AudioContext;
  if (typeof window === "undefined") return undefined;
  const host = window as Window & { webkitAudioContext?: typeof AudioContext };
  return typeof host.webkitAudioContext === "function" ? host.webkitAudioContext : undefined;
}

export function webSpeechAvailable(): boolean {
  if (typeof window === "undefined") return false;
  if (desktopBridge()?.speech) return Boolean(secureHttpOrigin(window.location?.href));
  if (electronSpeechHost()) return false;
  const host = window as Window & {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(host.SpeechRecognition ?? host.webkitSpeechRecognition);
}

/**
 * Phones cannot hold a speech session open: `start()` replays the system tone on every
 * restart and the session ends at each pause, so Web Speech there means one beep per
 * phrase and a transcript that keeps getting cut. Server transcription records silently,
 * so prefer it on mobile browsers wherever a provider can transcribe.
 */
export function prefersServerDictation(): boolean {
  if (typeof navigator === "undefined") return false;
  const agent = typeof navigator.userAgent === "string" ? navigator.userAgent : "";
  if (/android|iphone|ipod|ipad|mobile/i.test(agent)) return true;
  // iPadOS 13+ reports a desktop Safari user agent, so fall back to touch support.
  const touchPoints = typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0;
  return touchPoints > 1 && /macintosh/i.test(agent);
}

export function usesServerDictation(transcribe: boolean | undefined): boolean {
  return (
    (prefersServerDictation() && transcribe !== false) ||
    Boolean(desktopBridge()?.speech && transcribe) ||
    (!webSpeechAvailable() && Boolean(transcribe))
  );
}

export function callInputAvailable(transcribe: boolean, automatic: boolean): boolean {
  if (!automatic && !usesServerDictation(transcribe)) return webSpeechAvailable();
  return (
    transcribe &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder === "function" &&
    Boolean(audioContextCtor())
  );
}

/** English UI follows the browser; other UI languages keep matching regional variants. */
export function recognitionLanguage(): string {
  return recognitionLocaleTag(getActiveUiLocale(), navigator.language);
}

/**
 * Language hint for server transcription: the primary subtag of the app's own locale
 * (`es`, `pt`, `zh`). Undefined leaves detection to the provider, as when the app is in English
 * and the browser is not: either could be the language spoken.
 */
export function transcriptionLanguage(): string | undefined {
  const [language] = speechLocaleTag(getActiveUiLocale()).split("-");
  return recognitionLanguage().split("-")[0] === language ? language : undefined;
}
