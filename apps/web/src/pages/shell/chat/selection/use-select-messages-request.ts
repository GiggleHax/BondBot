import { useCallback, useState } from "react";

const PENDING_SELECT_MESSAGES_KEY = "bondbot:pending-select-messages";
const PENDING_SELECT_MESSAGES_TTL_MS = 30_000;

type SelectMessagesRequest = { botId: string; nonce: number };

function readPendingSelectMessages(): SelectMessagesRequest | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_SELECT_MESSAGES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { botId?: unknown; nonce?: unknown };
    if (
      typeof parsed.botId === "string" &&
      typeof parsed.nonce === "number" &&
      Date.now() - parsed.nonce < PENDING_SELECT_MESSAGES_TTL_MS
    ) {
      return { botId: parsed.botId, nonce: parsed.nonce };
    }
    window.sessionStorage.removeItem(PENDING_SELECT_MESSAGES_KEY);
  } catch {
    // Ignore storage errors (private browsing, SSR, etc.).
  }
  return null;
}

function writePendingSelectMessages(request: SelectMessagesRequest | null) {
  try {
    if (request) {
      window.sessionStorage.setItem(PENDING_SELECT_MESSAGES_KEY, JSON.stringify(request));
    } else {
      window.sessionStorage.removeItem(PENDING_SELECT_MESSAGES_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

/** A request from the bot menu to start picking messages, kept across a reload into another space. */
export function useSelectMessagesRequest() {
  const [selectMessagesRequest, setSelectMessagesRequest] = useState<SelectMessagesRequest | null>(
    () => readPendingSelectMessages(),
  );
  const handleSelectMessagesHandled = useCallback(() => {
    writePendingSelectMessages(null);
    setSelectMessagesRequest(null);
  }, []);
  const requestSelectMessages = useCallback((botId: string, inOtherSpace: boolean) => {
    const request = { botId, nonce: Date.now() };
    writePendingSelectMessages(inOtherSpace ? request : null);
    if (inOtherSpace) return;
    setSelectMessagesRequest((prev) => ({
      botId,
      nonce: Math.max(request.nonce, (prev?.nonce ?? 0) + 1),
    }));
  }, []);
  return { selectMessagesRequest, requestSelectMessages, handleSelectMessagesHandled };
}
