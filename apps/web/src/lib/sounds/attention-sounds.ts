// Local addition (BondBot): the "needs attention" sounds a person can choose from.

export const ATTENTION_SOUNDS = [
  { id: "style", name: "Match sound style" },
  { id: "error", name: "Same as Error" },
] as const;

export type AttentionSoundId = (typeof ATTENTION_SOUNDS)[number]["id"];

export const DEFAULT_ATTENTION_SOUND: AttentionSoundId = "style";
