import { t } from "@lingui/core/macro";
import type { Bot, SearchHit, ThreadMessage } from "@rakazo/contracts";
import {
  messageAuthorName,
  searchHitListKey,
  searchHitPreview,
  searchHitThreadTarget,
  snippetAroundMatch,
} from "@rakazo/core";
import { searchKindLabel } from "@rakazo/i18n/search";
import { BotAvatar, CommandItem } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { FileText, Link2, Repeat, Users } from "lucide-react";
import { Fragment } from "react";
import { formatRelativeTime } from "../../lib/locale/relative-time";
import { useQueryUserId, useSpaceQueries } from "../../lib/query/query";
import { previewMessageText } from "./chat/chat-shared";

export const paletteHitValue = (hit: SearchHit) =>
  `hit:${searchHitListKey(hit).replaceAll("\u0000", ":")}`;

/** `text` with every place the search matches marked. */
function MatchedText({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return text;
  const pattern = new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  return text.split(pattern).map((part, index) =>
    index % 2 ? (
      <mark key={index} className="rounded-xs bg-warning/30 text-foreground">
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

const KIND_ICON = {
  conversation: Users,
  message: Users,
  file: FileText,
  link: Link2,
  routine: Repeat,
} as const;

/** One search result. The highlighted message also shows what was said right around it. */
export function PaletteHit({
  hit,
  bot,
  query,
  selected,
  onSelect,
}: {
  hit: SearchHit;
  bot: Bot | undefined;
  query: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = KIND_ICON[hit.kind];
  const chat = hit.groupName ?? hit.botName ?? "";
  const isMessage = hit.kind === "message";
  return (
    <CommandItem
      value={paletteHitValue(hit)}
      data-testid={`command-palette-${hit.kind}`}
      onSelect={onSelect}
      className="flex-col items-stretch gap-0 rounded-xl! px-2.5 py-2.5 [&>svg]:hidden"
    >
      <span className="flex min-w-0 items-center gap-3">
        {isMessage && bot ? (
          <BotAvatar avatarSet={bot.avatarSet} color={bot.color} identity={bot.id} size={32} />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon size={16} strokeWidth={1.8} aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-foreground" dir="auto">
            <MatchedText
              text={isMessage ? searchHitPreview(hit.snippet) : hit.title}
              query={query}
            />
          </span>
          <span className="mt-0.5 block truncate text-body-sm text-muted-foreground" dir="auto">
            {isMessage || hit.kind === "conversation" ? null : (
              <span className="me-2">{searchKindLabel(hit)}</span>
            )}
            {chat}
          </span>
        </span>
        {hit.createdAt ? (
          <span className="shrink-0 text-label text-muted-foreground tabular-nums">
            {formatRelativeTime(hit.createdAt)}
          </span>
        ) : null}
      </span>
      {isMessage && selected ? <TalkAround hit={hit} query={query} /> : null}
    </CommandItem>
  );
}

const hasText = (message: ThreadMessage) =>
  message.blocks.some((block) => block.kind === "text" && block.text.trim());

/** The found message between the ones said just before and after it. */
export function talkAround(messages: readonly ThreadMessage[], messageId: string) {
  const said = messages.filter((message) => message.id === messageId || hasText(message));
  const at = said.findIndex((message) => message.id === messageId);
  return at < 0 ? [] : said.slice(Math.max(0, at - 1), at + 2);
}

function TalkAround({ hit, query }: { hit: SearchHit; query: string }) {
  const queries = useSpaceQueries();
  const viewerId = useQueryUserId() ?? undefined;
  const { data } = useQuery(
    queries.threads.messages.queryOptions({
      input: { ...searchHitThreadTarget(hit), around: { messageId: hit.messageId } },
    }),
  );
  const lines = talkAround(data?.messages ?? [], hit.messageId ?? "");
  if (lines.length < 2) return null;
  return (
    <span
      data-testid="command-palette-around"
      className="ms-11 mt-2 flex min-w-0 flex-col gap-1 border-s border-border ps-3 text-body-sm"
      dir="auto"
    >
      {lines.map((message) => {
        const found = message.id === hit.messageId;
        const text = previewMessageText(message);
        return (
          <span
            key={message.id}
            className={`line-clamp-2 wrap-anywhere ${found ? "text-foreground" : "text-muted-foreground"}`}
          >
            {`${messageAuthorName(message, viewerId, () => hit.botName, { you: t`You`, bot: t`Bot` })}: `}
            {found ? <MatchedText text={snippetAroundMatch(text, query)} query={query} /> : text}
          </span>
        );
      })}
    </span>
  );
}
