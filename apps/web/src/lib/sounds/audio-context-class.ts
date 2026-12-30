/** The browser's AudioContext, under its prefixed name where only that exists. */
export function audioContextClass(): typeof AudioContext | undefined {
  const host: { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext } =
    globalThis;
  return host.AudioContext ?? host.webkitAudioContext;
}
