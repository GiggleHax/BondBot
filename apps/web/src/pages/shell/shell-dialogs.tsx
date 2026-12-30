import { Trans } from "@lingui/react/macro";
import type { Bot, Me, Space } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  DEFAULT_NEW_BOT_AVATAR_SET,
  GROUP_NAME_MAX_LENGTH,
} from "@rakazo/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ComponentProps, RefObject } from "react";
import { Suspense, useDeferredValue, useEffect, useState } from "react";
import { ErrorBoundary, lazyOverlay } from "../../components/ErrorBoundary";
import { forgetClearedThread } from "../../lib/chat/preload-chats";
import { forgetBotDrafts, forgetUnsavedDrafts } from "../../lib/composer/composer-draft";
import { PAGE_PARAM } from "../../lib/pages/pages";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import { useQueryUserId, useSpaceQueries } from "../../lib/query/query";
import type { createSpaceRpc, RpcClient } from "../../lib/query/rpc";
import { selectSpace } from "../../lib/query/rpc";
import { SpaceRpcProvider, useBoundSpaceId } from "../../lib/query/space-rpc";
import type { CreateBotDialogInput } from "./bots/create-bot-dialog";
import type { Panel } from "./right-panel-state";
import type { SettingsSection, ShellOverlay } from "./shell-overlay-url";
import type { ComputerVpnController } from "./use-computer-vpn";
import { usePaletteActions } from "./use-palette-actions";
import { usePaletteSearch } from "./use-palette-search";
import type { ShellDialogsState } from "./use-shell-dialogs";
import { searchHitRoute } from "./use-shell-navigation";

const CreateBotDialog = lazyComponent(() =>
  import("./bots/create-bot-dialog").then((module) => module.CreateBotDialog),
);
const CommandPalette = lazyComponent(() =>
  import("./command-palette").then((module) => module.CommandPalette),
);
const KeyboardShortcutsDialog = lazyComponent(() =>
  import("./keyboard-shortcuts-dialog").then((module) => module.KeyboardShortcutsDialog),
);

const loadDialogs = () => import("./create-delete-dialogs");
const ClearConversationDialog = lazyOverlay(() =>
  loadDialogs().then((m) => m.ClearConversationDialog),
);
const DeleteBotDialog = lazyOverlay(() => loadDialogs().then((m) => m.DeleteBotDialog));
const DeleteItemDialog = lazyOverlay(() => loadDialogs().then((m) => m.DeleteItemDialog));
const NewBotSectionDialog = lazyOverlay(() => loadDialogs().then((m) => m.NewBotSectionDialog));
const NewSpaceDialog = lazyOverlay(() => loadDialogs().then((m) => m.NewSpaceDialog));
const RenameBotSectionDialog = lazyOverlay(() =>
  loadDialogs().then((m) => m.RenameBotSectionDialog),
);
const RenameChatDialog = lazyOverlay(() => loadDialogs().then((m) => m.RenameChatDialog));

export type { ShellDialogsState } from "./use-shell-dialogs";
export { useShellDialogs } from "./use-shell-dialogs";

export function KeyboardShortcuts(props: ComponentProps<typeof KeyboardShortcutsDialog>) {
  return props.open ? (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <KeyboardShortcutsDialog {...props} />
      </Suspense>
    </ErrorBoundary>
  ) : null;
}

/** The shell's confirmation dialogs and command palette. */
export function ShellDialogs({
  dialogs,
  rpc,
  bots,
  activeId,
  activeGroupId,
  alive,
  navigate,
  setPanel,
  refreshBots,
  closeMobileSidebar,
  createBot,
  me,
  spaces,
  vpn,
  clearOpenThread,
  discardChatAttachments,
  deleteRoutineDialogProps,
  messagingEnabled,
  onShortcuts,
  setOverlay,
  openSettings,
}: {
  dialogs: ShellDialogsState;
  rpc: ReturnType<typeof createSpaceRpc>;
  bots: Bot[];
  activeId: string | undefined;
  activeGroupId: string | undefined;
  alive: RefObject<boolean>;
  navigate: (path: string) => void;
  setPanel: (panel: Panel) => void;
  refreshBots: (includeArchived?: boolean) => Promise<void>;
  closeMobileSidebar: () => void;
  createBot: (
    inputs: CreateBotDialogInput[],
    client: RpcClient,
    onItemCreated?: (index: number) => void,
  ) => Promise<void>;
  /** Gives a new bot the account's avatar set and starts it in the shell's space. */
  me: Me | null | undefined;
  spaces: readonly Space[];
  /** Offers a VPN for the new bot where the server has one. */
  vpn?: ComputerVpnController;
  clearOpenThread: () => void;
  /** Drops a deleted chat's pending attachments with their previews. */
  discardChatAttachments: (threadKey: string) => void;
  deleteRoutineDialogProps: ComponentProps<typeof DeleteItemDialog> | null;
  messagingEnabled: boolean;
  onShortcuts: () => void;
  setOverlay: (overlay: ShellOverlay) => void;
  openSettings: (section: SettingsSection) => void;
}) {
  const shellSpaceId = useBoundSpaceId();
  const userId = useQueryUserId();
  const {
    deleteTarget,
    setDeleteTarget,
    deleteGroupTarget,
    setDeleteGroupTarget,
    renameTarget,
    setRenameTarget,
    clearTarget,
    setClearTarget,
    newSectionTarget,
    setNewSectionTarget,
    renameSectionTarget,
    setRenameSectionTarget,
    deleteSectionTarget,
    setDeleteSectionTarget,
    newSpaceOpen,
    setNewSpaceOpen,
    createBotOpen,
    setCreateBotOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
  } = dialogs;
  const queries = useSpaceQueries();
  const [pageSearch, setPageSearch] = useState("");
  useEffect(() => {
    if (!commandPaletteOpen) setPageSearch("");
  }, [commandPaletteOpen]);
  const pageQuery = useDeferredValue(pageSearch.trim());
  const found = usePaletteSearch(pageSearch);
  const pages = useQuery({
    ...queries.pages.list.queryOptions({ input: pageQuery ? { query: pageQuery } : {} }),
    enabled: commandPaletteOpen,
    placeholderData: keepPreviousData,
  });
  const paletteActions = usePaletteActions({
    me,
    messagingEnabled,
    onNewBot: () => setCreateBotOpen(true),
    onNewGroup: () => setPanel("create-group"),
    onNewSection: () => setNewSectionTarget({ kind: "empty" }),
    onNewSpace: () => setNewSpaceOpen(true),
    onShortcuts,
    setOverlay,
    openSettings,
  });
  return (
    <>
      {deleteTarget ? (
        <SpaceRpcProvider spaceId={deleteTarget.spaceId}>
          <DeleteBotDialog
            bot={deleteTarget}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={async (deleteMemories) => {
              const { removedGroupIds = [] } = await rpc.bots.remove(
                {
                  botId: deleteTarget.id,
                  deleteMemories,
                },
                { context: { spaceId: deleteTarget.spaceId } },
              );
              forgetBotDrafts(deleteTarget.id, removedGroupIds);
              for (const groupId of removedGroupIds) discardChatAttachments(groupId);
              discardChatAttachments(deleteTarget.id);
              setDeleteTarget(null);
              if (deleteTarget.id === activeId) setPanel(null);
              await refreshBots(true);
            }}
          />
        </SpaceRpcProvider>
      ) : null}

      {deleteGroupTarget ? (
        <DeleteItemDialog
          item={deleteGroupTarget}
          noun="group"
          onCancel={() => setDeleteGroupTarget(null)}
          onConfirm={async () => {
            await rpc.groups.remove(
              { groupId: deleteGroupTarget.id },
              { context: { spaceId: deleteGroupTarget.spaceId } },
            );
            forgetUnsavedDrafts({ groupId: deleteGroupTarget.id });
            discardChatAttachments(deleteGroupTarget.id);
            setDeleteGroupTarget(null);
            if (deleteGroupTarget.id === activeGroupId) setPanel(null);
            await refreshBots(true);
          }}
        />
      ) : null}

      {renameTarget ? (
        <RenameChatDialog
          key={`${renameTarget.kind}:${renameTarget.chat.id}`}
          item={renameTarget.chat}
          noun={renameTarget.kind}
          maxLength={renameTarget.kind === "group" ? GROUP_NAME_MAX_LENGTH : BOT_NAME_MAX_LENGTH}
          onCancel={() => setRenameTarget(null)}
          onConfirm={async (name) => {
            if (renameTarget.kind === "bot") {
              await rpc.bots.update(
                { botId: renameTarget.chat.id, name },
                { context: { spaceId: renameTarget.chat.spaceId } },
              );
            } else {
              await rpc.groups.update(
                { groupId: renameTarget.chat.id, name },
                { context: { spaceId: renameTarget.chat.spaceId } },
              );
            }
            setRenameTarget(null);
            await refreshBots();
          }}
        />
      ) : null}

      {newSectionTarget ? (
        <NewBotSectionDialog
          bot={newSectionTarget.kind === "empty" ? undefined : newSectionTarget.chat}
          spaces={newSectionTarget.kind === "empty" ? spaces : undefined}
          currentSpaceId={me?.spaceId ?? shellSpaceId}
          onCancel={() => setNewSectionTarget(null)}
          onConfirm={async (name, client, spaceId) => {
            const targetSpaceId =
              newSectionTarget.kind === "empty" ? spaceId : newSectionTarget.chat.spaceId;
            await client.botSections.create(
              newSectionTarget.kind === "bot"
                ? { botId: newSectionTarget.chat.id, name }
                : newSectionTarget.kind === "group"
                  ? { groupId: newSectionTarget.chat.id, name }
                  : { name },
              targetSpaceId ? { context: { spaceId: targetSpaceId } } : undefined,
            );
            setNewSectionTarget(null);
            await refreshBots();
          }}
        />
      ) : null}

      {renameSectionTarget ? (
        <RenameBotSectionDialog
          section={renameSectionTarget.section}
          onCancel={() => setRenameSectionTarget(null)}
          onConfirm={async (name, client) => {
            await client.botSections.update(
              {
                sectionId: renameSectionTarget.section.id,
                name,
              },
              { context: { spaceId: renameSectionTarget.spaceId } },
            );
            setRenameSectionTarget(null);
            await refreshBots();
          }}
        />
      ) : null}

      {deleteSectionTarget ? (
        <DeleteItemDialog
          item={deleteSectionTarget.section}
          noun="section"
          description={<Trans>Its bots and groups are kept and leave the section.</Trans>}
          onCancel={() => setDeleteSectionTarget(null)}
          onConfirm={async () => {
            await rpc.botSections.remove(
              { sectionId: deleteSectionTarget.section.id },
              { context: { spaceId: deleteSectionTarget.spaceId } },
            );
            setDeleteSectionTarget(null);
            await refreshBots();
          }}
        />
      ) : null}

      {commandPaletteOpen ? (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <CommandPalette
              open={commandPaletteOpen}
              onOpenChange={setCommandPaletteOpen}
              bots={bots}
              onSelectBot={(id) => {
                closeMobileSidebar();
                navigate(`/app/${id}`);
              }}
              pages={pages.data?.items.filter((page) => page.groupId || page.botId)}
              onSearchChange={setPageSearch}
              found={found}
              onSelectHit={(hit) => {
                closeMobileSidebar();
                navigate(searchHitRoute(hit));
              }}
              onSelectPage={(page) => {
                closeMobileSidebar();
                const chat = page.groupId ? `/app/g/${page.groupId}` : `/app/${page.botId}`;
                navigate(`${chat}?${PAGE_PARAM}=${encodeURIComponent(page.id)}`);
              }}
              actions={paletteActions.map((action) => ({
                ...action,
                onSelect: () => {
                  closeMobileSidebar();
                  action.onSelect();
                },
              }))}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {createBotOpen ? (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <CreateBotDialog
              avatarSet={me?.botAvatarSet ?? DEFAULT_NEW_BOT_AVATAR_SET}
              bots={bots}
              spaces={spaces}
              currentSpaceId={shellSpaceId ?? me?.spaceId ?? null}
              vpn={vpn}
              onCancel={() => setCreateBotOpen(false)}
              onCreate={createBot}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {newSpaceOpen ? (
        <SpaceRpcProvider spaceId={newSpaceOpen === true ? undefined : newSpaceOpen.spaceId}>
          <NewSpaceDialog
            onCancel={() => setNewSpaceOpen(false)}
            onCreate={async (name, client) => (await client.spaces.create({ name })).id}
            loadItems={() => rpc.availability.items()}
            chooseItems={async (spaceId, items, client) => {
              await client.availability.chooseForSpace({
                spaceId,
                items: items.map(({ kind, id }) => ({ kind, id })),
              });
            }}
            onDone={(spaceId) => {
              if (!alive.current) return;
              if (!selectSpace(spaceId)) {
                setNewSpaceOpen(false);
                void refreshBots();
                return;
              }
              window.location.assign("/onboarding");
            }}
          />
        </SpaceRpcProvider>
      ) : null}

      {clearTarget ? (
        <ClearConversationDialog
          bot={clearTarget.chat}
          isBot={clearTarget.kind === "bot"}
          onCancel={() => setClearTarget(null)}
          onConfirm={async (options) => {
            await rpc.threads.clear(
              clearTarget.kind === "bot"
                ? {
                    botId: clearTarget.chat.id,
                    clearConversation: options.clearConversation,
                    clearMemories: options.clearMemories,
                    clearSkills: options.clearSkills,
                  }
                : { groupId: clearTarget.chat.id },
              { context: { spaceId: clearTarget.chat.spaceId } },
            );
            if (
              options.clearConversation &&
              ((clearTarget.kind === "bot" && activeId === clearTarget.chat.id) ||
                (clearTarget.kind === "group" && activeGroupId === clearTarget.chat.id))
            ) {
              clearOpenThread();
            }
            void forgetClearedThread(
              userId,
              clearTarget.chat.spaceId,
              clearTarget.kind === "bot"
                ? { botId: clearTarget.chat.id }
                : { groupId: clearTarget.chat.id },
            );
            setClearTarget(null);
            await refreshBots();
          }}
        />
      ) : null}

      {deleteRoutineDialogProps ? <DeleteItemDialog {...deleteRoutineDialogProps} /> : null}
    </>
  );
}
