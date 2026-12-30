// @vitest-environment ctrl-dom

import type { Bot, Group } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { act, Suspense, startTransition, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chatBubbleThemePreference,
  DEFAULT_CHAT_BUBBLE_THEME,
} from "../../lib/preferences/chat-bubble-colors";
import { FIXED_USER_BUBBLE, useActiveChat, useUserBubble } from "./use-active-chat";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("useUserBubble", () => {
  it("uses the universal Telegram-style color regardless of bot color", () => {
    expect(FIXED_USER_BUBBLE).toEqual({
      background: DEFAULT_CHAT_BUBBLE_THEME.userBackground,
      foreground: DEFAULT_CHAT_BUBBLE_THEME.userForeground,
    });

    let bubble: ReturnType<typeof useUserBubble>;
    function Harness({ bot }: { bot: Pick<Bot, "id" | "color"> }) {
      bubble = useUserBubble(bot);
      return null;
    }

    act(() => {
      root.render(<Harness bot={{ id: "bot-a", color: "#3B82F6" }} />);
    });
    expect(bubble).toEqual(FIXED_USER_BUBBLE);

    act(() => {
      root.render(<Harness bot={{ id: "bot-b", color: "#FF781C" }} />);
    });
    expect(bubble).toEqual(FIXED_USER_BUBBLE);
  });

  it("follows customized BondBot chat colors in both bot and group chats", () => {
    act(() => {
      chatBubbleThemePreference.set({
        preset: "custom",
        userBackground: "#0b63d6",
        userForeground: "#ffffff",
        botBackground: "#202c33",
        botForeground: "#e9edef",
        chatBackground: "#0b141a",
      });
    });

    let result: ReturnType<typeof useActiveChat> | undefined;
    const bots = [
      {
        id: "bot-a",
        name: "Alpha",
        color: "#FF781C",
        status: "idle",
        unread: false,
        updatedAt: "",
      },
    ] as unknown as Bot[];
    const groups = [
      { id: "group-1", name: "Team", members: [], unread: false, updatedAt: "" },
    ] as unknown as Group[];

    function Probe({ botId, groupId }: { botId?: string; groupId?: string }) {
      result = useActiveChat({
        botId,
        groupId,
        startChat: undefined,
        bots,
        groups,
        now: 0,
        openSpaceId: null,
      });
      return null;
    }

    act(() => root.render(<Probe botId="bot-a" />));
    expect(result?.userBubble).toEqual({ background: "#0b63d6", foreground: "#ffffff" });
    expect(result?.botBubble).toEqual({ background: "#202c33", foreground: "#e9edef" });
    expect(result?.chatBackground).toBe("#0b141a");

    act(() => root.render(<Probe groupId="group-1" />));
    expect(result?.userBubble).toEqual({ background: "#0b63d6", foreground: "#ffffff" });
    expect(result?.botBubble).toEqual({ background: "#202c33", foreground: "#e9edef" });
  });
});

it("keeps callbacks and the saved chat on the visible one while a group switch suspends", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const pending = deferred<void>();
  let readTarget!: () => (string | undefined)[];
  let attempted = false;

  function Chat({ groupId, loading }: { groupId?: string; loading?: boolean }) {
    const { active, activeGroup, activeBotId, activeGroupId } = useActiveChat({
      botId: undefined,
      groupId,
      startChat: { botId: "cached" },
      bots: [{ id: "cached", color: "#335599" } as Bot],
      groups: [{ id: "room" } as Group],
      now: 0,
      openSpaceId: "space-a",
    });
    useLayoutEffect(() => {
      readTarget = () => [activeBotId.current, activeGroupId.current];
    }, [activeBotId, activeGroupId]);
    if (loading) {
      attempted = true;
      throw pending.promise;
    }
    return active?.id ?? activeGroup?.id;
  }

  try {
    await act(async () =>
      root.render(
        <Suspense>
          <Chat />
        </Suspense>,
      ),
    );
    const read = readTarget;
    await act(async () => {
      startTransition(() =>
        root.render(
          <Suspense>
            <Chat groupId="room" loading />
          </Suspense>,
        ),
      );
    });
    expect(attempted).toBe(true);
    expect(host.textContent).toBe("cached");
    expect(read()).toEqual(["cached", undefined]);
    expect(localStorage.getItem("rakazo:last-chat")).toBeNull();
    await act(async () =>
      root.render(
        <Suspense>
          <Chat groupId="room" />
        </Suspense>,
      ),
    );
    expect(host.textContent).toBe("room");
    expect(read()).toEqual([undefined, "room"]);
    expect(localStorage.getItem("rakazo:last-chat")).toContain("/app/g/room");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
