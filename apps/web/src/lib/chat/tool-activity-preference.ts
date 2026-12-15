import { createStoredPreference } from "../preferences/stored-preference";

export const TOOL_ACTIVITY_STORAGE_KEY = "rakazo.showToolActivity";

/** On by default: a bot's steps show while it works. Only a saved "off" hides them. */
export function normalizeToolActivityEnabled(raw: string | null | undefined): boolean {
  return raw?.trim().toLowerCase() !== "off";
}

export const toolActivityPreference = createStoredPreference({
  key: TOOL_ACTIVITY_STORAGE_KEY,
  parse: normalizeToolActivityEnabled,
  serialize: (enabled) => (enabled ? "on" : "off"),
});
