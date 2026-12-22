import { useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import type { FleetInboxItem } from "@rakazo/contracts";
import { plainTextFromMarkdown } from "@rakazo/core";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { formatRelativeTime } from "../../../lib/locale/relative-time";
import { queryClient, useQueryUserId, useSave } from "../../../lib/query/query";
import { rosterChanges } from "../../../lib/query/space-changes";
import { useEventListener } from "../../../lib/use-event-listener";
import { fetchFleetInbox } from "../fleet/fleet-api";
import { chatAlertRoute } from "../use-shell-navigation";

/** Cards shown before the rest fold away, so a busy morning never hides the bots. */
const SHOWN = 3;
/** More choices than this read better on the chat's own card. */
const MAX_CHOICES = 4;
const WRAPPING_BUTTON =
  "h-auto min-h-7 min-w-0 max-w-full py-1 text-start whitespace-normal wrap-anywhere";

/** What a press of each choice answers with, or null where the chat has to take the answer. */
export function sidebarChoices(
  item: FleetInboxItem,
): { answer: string; label: string; primary: boolean }[] | null {
  if (item.kind !== "approval" || item.answerInChat) return null;
  if (!item.actions.length || item.actions.length > MAX_CHOICES) return null;
  const approval = item.metadata?.isApproval === true;
  return item.actions.map((action) => ({
    // An approval's item names its two choices for the inbox; the chat's card answers "allow".
    answer: approval && action.id === "approve" ? "allow" : action.id,
    label: action.label,
    primary: action.variant === "primary",
  }));
}

function chatPath({ botId, groupId, externalConversationId, spaceId }: FleetInboxItem) {
  return chatAlertRoute({
    botId: botId ?? "",
    groupId: groupId ?? undefined,
    externalConversationId: externalConversationId ?? undefined,
    spaceId,
  });
}

/** Every question the person's bots are stopped on, longest wait first, above the bot list. */
export function NeedsYou({ onOpen }: { onOpen: (spaceId: string, path: string) => void }) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const queryKey = ["needs-you", userId];
  const { data } = useQuery({ queryKey, queryFn: ({ signal }) => fetchFleetInbox(signal) });
  const reread = () => void queryClient.invalidateQueries({ queryKey });
  useEventListener(rosterChanges, "change", reread);
  const [showAll, setShowAll] = useState(false);
  // A VPN prompt has its own bar in the chat; nothing here is waiting for words from the person.
  const items = (data ?? [])
    .filter((item) => item.kind !== "vpn_switch" && item.botId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const now = useNow(items.length ? 60_000 : null);
  if (!items.length) return null;
  const shown = showAll ? items : items.slice(0, SHOWN);
  const hidden = items.length - shown.length;
  return (
    <section
      aria-label={t`Needs you`}
      data-testid="needs-you"
      className="mb-2 flex shrink-0 flex-col gap-2"
    >
      {shown.map((item) => (
        <NeedsYouCard
          key={item.id}
          item={item}
          now={now}
          onOpen={() => onOpen(item.spaceId, chatPath(item))}
          onAnswered={() => {
            queryClient.setQueryData<FleetInboxItem[]>(queryKey, (current) =>
              current?.filter((entry) => entry.id !== item.id),
            );
          }}
          onStale={reread}
        />
      ))}
      {hidden > 0 ? (
        <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          {t`Show ${hidden} more`}
        </Button>
      ) : null}
    </section>
  );
}

function NeedsYouCard({
  item,
  now,
  onOpen,
  onAnswered,
  onStale,
}: {
  item: FleetInboxItem;
  now: number;
  onOpen: () => void;
  onAnswered: () => void;
  onStale: () => void;
}) {
  const { t } = useLingui();
  const choices = sidebarChoices(item);
  const answer = useSave({
    spaceId: item.spaceId,
    save: async (value: string, rpc) => {
      if (!item.botId || !item.runId || !item.messageId) return;
      await rpc.threads.answer({
        ...(item.groupId
          ? { groupId: item.groupId }
          : { botId: item.botId, sideThreadId: item.sideThreadId ?? undefined }),
        runId: item.runId,
        messageId: item.messageId,
        answer: value,
      });
    },
    failed: t`Could not send your answer`,
    onSaved: onAnswered,
    // Often it was answered elsewhere, so read again what is still waiting.
    onFailed: onStale,
    closesScreen: true,
  });
  return (
    <div
      data-testid="needs-you-card"
      data-chat-block="needs"
      className="min-w-0 rounded-xl bg-card p-3"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full min-w-0 items-center gap-2 text-start outline-none focus-visible:underline"
      >
        <BotAvatar
          avatarSet={item.botAvatarSet ?? undefined}
          color={item.botColor ?? ""}
          identity={item.botId ?? undefined}
          size={24}
        />
        <span className="min-w-0 flex-1 truncate text-body-sm font-semibold text-foreground">
          {item.botName}
        </span>
        {/* A takeover's item carries when its run began, not when it stopped for the person. */}
        {item.kind === "takeover" ? null : (
          <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
            {formatRelativeTime(item.createdAt, new Date(now))}
          </span>
        )}
      </button>
      {/* Scrolls instead of cutting off: a choice is never offered with part of its question hidden. */}
      <div className="rk-scroll mt-2 max-h-40 overflow-y-auto text-body-sm whitespace-pre-wrap text-foreground wrap-anywhere">
        {item.kind === "takeover"
          ? t`Needs you at its computer`
          : plainTextFromMarkdown(item.title)}
        {item.detail && choices ? (
          <p className="mt-1 text-label text-muted-foreground">{item.detail}</p>
        ) : null}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {choices ? (
          choices.map((choice) => (
            <Button
              key={choice.answer}
              size="sm"
              variant={choice.primary ? "default" : "outline"}
              disabled={answer.pending}
              onClick={() => answer.run(choice.answer)}
              className={WRAPPING_BUTTON}
            >
              {choice.label}
            </Button>
          ))
        ) : (
          <Button size="sm" variant="outline" onClick={onOpen}>
            {t`Open chat`}
          </Button>
        )}
      </div>
    </div>
  );
}
