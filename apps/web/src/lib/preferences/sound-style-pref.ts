import type { SoundStyle } from "../sounds/sound-styles";
import { DEFAULT_SOUND_STYLE, SOUND_STYLES } from "../sounds/sound-styles";
import { createStoredPreference } from "./stored-preference";

/** The set of everyday chat sounds this device plays. */
export const soundStylePreference = createStoredPreference<SoundStyle>({
  key: "bondbot.soundStyle",
  parse: (raw) => SOUND_STYLES.find(({ id }) => id === raw)?.id ?? DEFAULT_SOUND_STYLE,
  serialize: (id) => (id === DEFAULT_SOUND_STYLE ? null : id),
});
