import type { Bot, Group } from "@rakazo/contracts";
import { chatSnoozed } from "@rakazo/core";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import {
  chatBubbleThemePreference,
  DEFAULT_CHAT_BUBBLE_THEME,
} from "../../lib/preferences/chat-bubble-colors";
import type { ChatTarget } from "../../lib/query/query";
import { rememberLastChat } from "../../lib/spaces/last-chat";

/** Default universal Telegram-style color for your bubbles; bot bubbles stay distinct. */
export const FIXED_USER_BUBBLE = {
  background: DEFAULT_CHAT_BUBBLE_THEME.userBackground,
  foreground: DEFAULT_CHAT_BUBBLE_THEME.userForeground,
};

/** My bubble in any chat, following the user's chosen BondBot chat colors (never per-bot). */
export function useUserBubble(bot: Pick<Bot, "color" | "id"> | undefined, hasChat = Boolean(bot)) {
  const theme = chatBubbleThemePreference.use();
  return useMemo(() => {
    if (!hasChat) return undefined;
    return { background: theme.userBackground, foreground: theme.userForeground };
  }, [hasChat, theme.userBackground, theme.userForeground]);
}

/** Bot bubble colors and optional chat background override from BondBot settings. */
export function useChatBubbleColors() {
  const theme = chatBubbleThemePreference.use();
  return useMemo(
    () => ({
      userBubble: { background: theme.userBackground, foreground: theme.userForeground },
      botBubble: { background: theme.botBackground, foreground: theme.botForeground },
      chatBackground: theme.chatBackground,
    }),
    [
      theme.userBackground,
      theme.userForeground,
      theme.botBackground,
      theme.botForeground,
      theme.chatBackground,
    ],
  );
}

/** The chat the shell shows: the one the route names, or one to stand in for it. */
export function useActiveChat({
  botId,
  groupId,
  startChat,
  bots,
  groups,
  now,
  openSpaceId,
}: {
  botId: string | undefined;
  groupId: string | undefined;
  /** The chat reopened from cache when the shell started. */
  startChat: ChatTarget | undefined;
  bots: Bot[];
  groups: Group[];
  now: number;
  openSpaceId: string | null;
}) {
  const inGroup = Boolean(groupId);
  // Until the route names the chat reopened from cache, that chat stands in for it.
  const routeChat = botId || groupId ? undefined : startChat;
  const active =
    inGroup || routeChat?.groupId
      ? undefined
      : (bots.find((b) => b.id === (botId ?? routeChat?.botId)) ??
        // With no chat named, open one that's in the list, not a snoozed one.
        bots.find((b) => !chatSnoozed(b, now)) ??
        bots[0]);
  const hasChat = Boolean(active) || inGroup;
  const { userBubble: chosenUser, botBubble: chosenBot, chatBackground } = useChatBubbleColors();
  const userBubble = hasChat ? chosenUser : undefined;
  const botBubble = hasChat ? chosenBot : undefined;
  const activeGroup = groups.find((group) => group.id === groupId);
  const activeBotId = useRef(active?.id);
  const activeGroupId = useRef(groupId);
  // A suspended switch must leave callbacks targeting the still-visible chat.
  useLayoutEffect(() => {
    activeBotId.current = active?.id;
    activeGroupId.current = groupId;
  }, [active?.id, groupId]);
  const openGroupId = activeGroup?.id;
  // A stand-in for a chat the route does not name is not one the user opened.
  const openBotId = active?.id === botId ? botId : undefined;
  useEffect(() => {
    // Point and Ask is a second window; its bot is not the chat the user left open.
    if (!openSpaceId || desktopBridge()?.pointAsk) return;
    if (openGroupId) rememberLastChat(openSpaceId, { groupId: openGroupId });
    else if (openBotId) rememberLastChat(openSpaceId, { botId: openBotId });
  }, [openSpaceId, openGroupId, openBotId]);
  return {
    inGroup,
    routeChat,
    active,
    activeGroup,
    activeBotId,
    activeGroupId,
    userBubble,
    botBubble,
    chatBackground: hasChat ? chatBackground : null,
  };
}
