// Local addition (BondBot): the "needs attention" sounds a person can choose from.

export const ATTENTION_SOUNDS = [
  { id: "dungeon-message", name: "Dungeon message" },
  { id: "first-contact", name: "First contact" },
  { id: "error", name: "Same as Error" },
  { id: "chime", name: "Original chime" },
] as const;

export type AttentionSoundId = (typeof ATTENTION_SOUNDS)[number]["id"];

export const DEFAULT_ATTENTION_SOUND: AttentionSoundId = "dungeon-message";
