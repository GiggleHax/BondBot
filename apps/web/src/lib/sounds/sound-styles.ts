// Local addition (BondBot): the sets of everyday sounds a person can choose between.

export const SOUND_STYLES = [
  { id: "retro", name: "Retro computer" },
  { id: "earlier", name: "Earlier sounds" },
  { id: "all", name: "All of them" },
] as const;

export type SoundStyle = (typeof SOUND_STYLES)[number]["id"];

export const DEFAULT_SOUND_STYLE: SoundStyle = "retro";

/** The versions of one sound, by the style they belong to. */
export type StyledSounds<T> = { retro: readonly T[]; earlier: readonly T[] };

export function soundsIn<T>({ retro, earlier }: StyledSounds<T>, style: SoundStyle): readonly T[] {
  return style === "all" ? [...retro, ...earlier] : { retro, earlier }[style];
}
