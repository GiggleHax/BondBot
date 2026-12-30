/** The browser's AudioContext, under its prefixed name where only that exists. */
export function audioContextClass(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  const host: Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  } = window;
  return host.AudioContext ?? host.webkitAudioContext;
}
