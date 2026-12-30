import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { PageIcon } from "@rakazo/chat-ui/web";
import type { Bot, PageSummary, SearchHit } from "@rakazo/contracts";
import {
  BotAvatar,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Kbd,
} from "@rakazo/ui-web";
import { Check } from "lucide-react";
import type { ComponentType } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Notice } from "../../components/Notice";
import { formatRelativeTime } from "../../lib/locale/relative-time";
import { desktopBridge } from "../../lib/platform/desktop";
import { useEventListener } from "../../lib/use-event-listener";
import { PaletteHit, paletteHitValue } from "./command-palette-search";
import { isApplePlatform } from "./shell-shortcuts";
import type { PaletteSearch } from "./use-palette-search";

/** Pages listed before anything is typed. */
const RECENT_PAGES = 5;
const NO_HITS: SearchHit[] = [];

export type CommandPaletteAction = {
  id: string;
  label: string;
  keywords?: string[];
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;
  checked?: boolean;
  onSelect: () => void;
};

function botSearchText(bot: Bot) {
  return `${bot.name} ${bot.description} ${bot.preview}`.toLowerCase();
}

function botSubtitle(bot: Bot) {
  return bot.description.trim() || bot.preview.trim();
}

export function CommandPalette({
  open,
  onOpenChange,
  bots,
  onSelectBot,
  actions,
  pages = [],
  onSelectPage,
  onSearchChange,
  found,
  onSelectHit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bots: Bot[];
  onSelectBot: (botId: string) => void;
  actions: CommandPaletteAction[];
  /** Pages bots built in this Space. */
  pages?: PageSummary[];
  onSelectPage?: (page: PageSummary) => void;
  /** The typed search, so pages beyond the first loaded can be asked for. */
  onSearchChange?: (search: string) => void;
  /** What the space's search found for the typed text. */
  found?: PaletteSearch;
  onSelectHit?: (hit: SearchHit) => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  useEffect(() => onSearchChange?.(search), [search, onSearchChange]);
  const desktop = Boolean(desktopBridge());
  const [modKey, setModKey] = useState("⌘");

  useEffect(() => {
    setModKey(isApplePlatform() ? "⌘" : "Ctrl");
  }, []);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const filteredBots = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return bots;
    return bots.filter((bot) => botSearchText(bot).includes(needle));
  }, [bots, search]);

  const filteredActions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return actions;
    return actions.filter(
      ({ label, keywords }) =>
        label.toLowerCase().includes(needle) ||
        keywords?.some((word) => word.toLowerCase().includes(needle)),
    );
  }, [actions, search]);

  // Without a search only the latest few pages show, so actions stay in reach; with one, titles
  // that start with it come first.
  const needle = search.trim().toLowerCase();
  const filteredPages = useMemo(() => {
    if (!needle) return pages.slice(0, RECENT_PAGES);
    const starts = (page: PageSummary) => page.title.toLowerCase().startsWith(needle);
    return pages
      .filter((page) => page.title.toLowerCase().includes(needle))
      .sort((a, b) => Number(starts(b)) - Number(starts(a)));
  }, [pages, needle]);
  // Typing a bot's name is how people switch bots, so that keeps leading; else what was said does.
  const botsFirst =
    needle === "" || filteredBots.some((bot) => bot.name.toLowerCase().startsWith(needle));
  const pagesGroup =
    filteredPages.length > 0 && onSelectPage ? (
      <CommandGroup heading={t`Pages`}>
        {filteredPages.map((page) => (
          <CommandItem
            key={page.id}
            value={`page:${page.id}`}
            data-testid={`command-palette-page-${page.id}`}
            onSelect={() => {
              onOpenChange(false);
              onSelectPage(page);
            }}
            className="items-center gap-3 rounded-xl! px-2.5 py-2.5"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-muted">
              <PageIcon className="h-[17px] w-[13px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-foreground" dir="auto">
                {page.title}
              </span>
              <span className="mt-0.5 block truncate text-body-sm text-muted-foreground">
                {formatRelativeTime(page.updatedAt)}
              </span>
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null;
  const botsGroup = filteredBots.length ? (
    <CommandGroup heading={needle ? t`Bots` : undefined}>
      {filteredBots.map((bot, index) => {
        const subtitle = botSubtitle(bot);
        // Browsers keep Cmd/Ctrl+1–9 for switching tabs, so only the desktop app answers them.
        const shortcut = desktop && index < 9 ? `${modKey}${index + 1}` : null;
        return (
          <CommandItem
            key={bot.id}
            value={bot.id}
            data-testid={`command-palette-bot-${bot.id}`}
            onSelect={() => {
              onSelectBot(bot.id);
              onOpenChange(false);
            }}
            className="items-center gap-3 rounded-xl! px-2.5 py-2.5"
          >
            <BotAvatar
              isPrimary={bot.isPrimary}
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={32}
              status={bot.status}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-foreground" dir="auto">
                {bot.name}
              </div>
              {subtitle ? (
                <div className="mt-0.5 truncate text-body-sm text-muted-foreground" dir="auto">
                  {subtitle}
                </div>
              ) : null}
            </div>
            {shortcut ? (
              <CommandShortcut className="tracking-normal">
                <Kbd>{shortcut}</Kbd>
              </CommandShortcut>
            ) : null}
          </CommandItem>
        );
      })}
    </CommandGroup>
  ) : null;
  const hits = found?.hits ?? NO_HITS;
  const hitGroups = needle
    ? [
        { heading: t`Messages`, hits: hits.filter((hit) => hit.kind === "message") },
        {
          heading: t`Files, links and routines`,
          hits: hits.filter((hit) => ["file", "link", "routine"].includes(hit.kind)),
        },
        // Bots have rows of their own here; groups have no other.
        {
          heading: t`Groups`,
          hits: hits.filter((hit) => hit.kind === "conversation" && hit.groupId),
        },
      ].filter((group) => group.hits.length > 0)
    : [];
  const foundGroups = hitGroups.map((group) => (
    <CommandGroup key={group.heading} heading={group.heading}>
      {group.hits.map((hit) => (
        <PaletteHit
          key={paletteHitValue(hit)}
          hit={hit}
          bot={bots.find((bot) => bot.id === hit.botId)}
          query={search}
          selected={selected === paletteHitValue(hit)}
          onSelect={() => {
            onOpenChange(false);
            onSelectHit?.(hit);
          }}
        />
      ))}
    </CommandGroup>
  ));
  // Results land above what was listed while they loaded: the highlight goes up with them, unless
  // the person has already moved it.
  const moved = useRef(false);
  const firstHit = botsFirst ? undefined : hitGroups[0]?.hits[0];
  const firstHitValue = firstHit ? paletteHitValue(firstHit) : null;
  useEffect(() => {
    if (firstHitValue && !moved.current) setSelected(firstHitValue);
  }, [firstHitValue]);
  useEventListener(open ? window : null, "keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) {
      return;
    }
    if (!desktop || !/^[1-9]$/.test(event.key)) return;
    const bot = filteredBots[Number(event.key) - 1];
    if (!bot) return;
    event.preventDefault();
    onSelectBot(bot.id);
    onOpenChange(false);
  });

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t`Command menu`}
      description={t`Search messages, pages, bots and settings`}
      className="sm:max-w-xl"
    >
      <Command
        shouldFilter={false}
        value={selected}
        onValueChange={setSelected}
        onKeyDown={(event) => {
          if (event.key.startsWith("Arrow")) moved.current = true;
        }}
        onPointerMove={() => {
          moved.current = true;
        }}
        className="rounded-xl! bg-popover"
        data-testid="command-palette"
      >
        <CommandInput
          value={search}
          onValueChange={(next) => {
            moved.current = false;
            setSearch(next);
          }}
          placeholder={t`Search`}
          aria-label={t`Search`}
          data-testid="command-palette-search"
        />
        <CommandList className="max-h-[min(60dvh,30rem)]" data-testid="command-palette-list">
          <CommandEmpty>
            {found?.searching ? <Trans>Searching…</Trans> : <Trans>No results</Trans>}
          </CommandEmpty>
          {botsFirst ? botsGroup : null}
          {foundGroups}
          {pagesGroup}
          {botsFirst ? null : botsGroup}
          {filteredActions.length > 0 ? (
            <CommandGroup>
              {filteredActions.map((action) => (
                <CommandItem
                  key={action.id}
                  value={action.id}
                  aria-checked={action.checked}
                  data-testid={`command-palette-action-${action.id}`}
                  onSelect={() => {
                    onOpenChange(false);
                    action.onSelect();
                  }}
                  className="items-center gap-3 rounded-xl! px-2.5 py-2.5"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <action.icon size={16} strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {action.label}
                  </span>
                  {action.checked ? (
                    <Check
                      size={16}
                      strokeWidth={1.8}
                      className="text-muted-foreground"
                      aria-hidden
                    />
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found?.error ? (
            <Notice tone="error" className="m-2">
              {found.error}
            </Notice>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
