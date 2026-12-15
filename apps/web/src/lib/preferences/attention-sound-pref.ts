import type { AttentionSoundId } from "../sounds/attention-sounds";
import { ATTENTION_SOUNDS, DEFAULT_ATTENTION_SOUND } from "../sounds/attention-sounds";
import { createStoredPreference } from "./stored-preference";

/** The sound this device plays when a bot needs the person. */
export const attentionSoundPreference = createStoredPreference<AttentionSoundId>({
  key: "bondbot.attentionSound",
  parse: (raw) => ATTENTION_SOUNDS.find(({ id }) => id === raw)?.id ?? DEFAULT_ATTENTION_SOUND,
  serialize: (id) => (id === DEFAULT_ATTENTION_SOUND ? null : id),
});
