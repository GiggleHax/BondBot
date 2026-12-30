import type { ColorTokens } from "@rakazo/ui-tokens";

export type UserBubble = { background: string; foreground: string };

const bubbleTokenCache = new WeakMap<ColorTokens, Map<string, ColorTokens>>();

/** Your bubbles keep one universal color across every chat. */
export const FIXED_USER_BUBBLE: UserBubble = { background: "#2B5278", foreground: "#FFFFFF" };

/** Apply the universal user bubble override onto the active theme tokens. */
export function withUserBubble(
  tokens: ColorTokens,
  userBubble: UserBubble | undefined,
): ColorTokens {
  if (!userBubble) return tokens;
  let byColor = bubbleTokenCache.get(tokens);
  if (!byColor) {
    byColor = new Map();
    bubbleTokenCache.set(tokens, byColor);
  }
  const key = `${userBubble.background}\0${userBubble.foreground}`;
  let cached = byColor.get(key);
  if (!cached) {
    cached = {
      ...tokens,
      chatUser: userBubble.background,
      chatUserForeground: userBubble.foreground,
    };
    byColor.set(key, cached);
  }
  return cached;
}
