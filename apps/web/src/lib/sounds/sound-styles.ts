// Local addition (BondBot): the sets of everyday sounds a person can choose between.

export const SOUND_STYLES = [
  { id: "retro", name: "Retro computer" },
  { id: "retroquake", name: "RetroQuake" },
  { id: "earlier", name: "Earlier sounds" },
  { id: "all", name: "All of them" },
] as const;

export type SoundStyle = (typeof SOUND_STYLES)[number]["id"];

export const DEFAULT_SOUND_STYLE: SoundStyle = "retro";

/** The versions of one sound, by the style they belong to. */
export type StyledSounds<T> = Record<Exclude<SoundStyle, "all">, readonly T[]>;

export function soundsIn<T>(sounds: StyledSounds<T>, style: SoundStyle): readonly T[] {
  if (style !== "all") return sounds[style];
  // Styles share some sounds, and each plays once in the mix.
  return [...new Set([...sounds.retro, ...sounds.retroquake, ...sounds.earlier])];
}
