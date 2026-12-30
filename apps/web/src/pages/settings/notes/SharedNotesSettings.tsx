import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { ORPCError } from "@orpc/client";
import type { MemoryDocument } from "@rakazo/contracts";
import { isDeletableMemoryDocument } from "@rakazo/contracts/bot-memory";
import { fetchFresh, writeSaved } from "@rakazo/core/query";
import {
  Badge,
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FormActions,
  ListSearchInput,
  SectionHeading,
  Skeleton,
  Textarea,
} from "@rakazo/ui-web";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rakazo/ui-web/components/ui/tooltip";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Download, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useOwnSpaces } from "../../../components/integrations/space-availability";
import { Notice } from "../../../components/Notice";
import { SettingsPageHeader } from "../../../components/settings/SettingsPageHeader";
import {
  SettingsCard,
  SettingsGroup,
  SettingsListRow,
} from "../../../components/settings/SettingsRows";
import { downloadArtifactBytes } from "../../../lib/pages/artifact-open";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { SpaceRpcProvider } from "../../../lib/query/space-rpc";

const NO_DOCS: MemoryDocument[] = [];

type MemoryChange = { kind: "save" | "remove" | "download"; doc: MemoryDocument };

function isConflict(error: unknown): boolean {
  return error instanceof ORPCError && error.code === "CONFLICT";
}

const PREVIEW_MAX_LENGTH = 160;
const PREVIEW_SCAN_LIMIT = 4096;

/** Turns an internal memory path like `MEMORY.md` into a plain user-facing title. */
export function memoryDocumentLabel(
  path: string,
  labels: { main: string; archive: string },
  allPaths?: readonly string[],
): string {
  const baseTitle = (value: string) =>
    value === "MEMORY.md"
      ? labels.main
      : value === "ARCHIVE.md"
        ? labels.archive
        : value.replace(/\.md$/i, "");
  const base = baseTitle(path);
  if (!allPaths) return base;
  const collides = allPaths.some((other) => other !== path && baseTitle(other) === base);
  return collides ? path : base;
}

/** One-line plain preview of a note, skipping leading markdown headings within a bounded prefix. */
function memoryPreviewLine(content: string): string | null {
  const scanLimit = Math.min(content.length, PREVIEW_SCAN_LIMIT);
  let start = 0;
  while (start < scanLimit) {
    const end = content.indexOf("\n", start);
    const sliceEnd = end === -1 ? scanLimit : Math.min(end, scanLimit);
    const line = content.slice(start, Math.min(sliceEnd, start + PREVIEW_MAX_LENGTH + 64)).trim();
    if (line && !line.startsWith("#")) {
      return line.length > PREVIEW_MAX_LENGTH
        ? `${line.slice(0, PREVIEW_MAX_LENGTH).trimEnd()}…`
        : line;
    }
    if (end === -1) break;
    start = end + 1;
  }
  return null;
}

type MemoryListQueryOptions = ReturnType<
  ReturnType<typeof useSpaceQueries>["memory"]["list"]["queryOptions"]
>;

/** Shared save, delete, download, and conflict-handling mutation for memory documents. */
export function useMemoryDocumentActions({
  list,
  extraStaleKeys = [],
  getDraft,
  getExpectedRevision,
  onSaved,
  onConflict,
}: {
  list: MemoryListQueryOptions;
  extraStaleKeys?: readonly (readonly unknown[])[];
  getDraft: () => string;
  getExpectedRevision: () => number | undefined;
  onSaved: (saved: MemoryDocument | null, input: MemoryChange) => void;
  onConflict: () => void;
}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const change = useSave({
    save: async ({ kind, doc }: MemoryChange, rpc): Promise<MemoryDocument | null> => {
      if (kind === "download") {
        const latest = (await fetchFresh(queryClient, list)).find((entry) => entry.id === doc.id);
        if (!latest) throw new Error("Document unavailable");
        downloadArtifactBytes(
          latest.path.split("/").at(-1) ?? latest.path,
          "text/markdown",
          new TextEncoder().encode(latest.content),
        );
        return null;
      }
      if (kind === "remove") {
        await rpc.memory.remove({ documentId: doc.id });
        await writeSaved(queryClient, list.queryKey, (current) =>
          (current ?? []).filter((entry) => entry.id !== doc.id),
        );
        return null;
      }
      const updated = await rpc.memory.update({
        documentId: doc.id,
        content: getDraft(),
        expectedRevision: getExpectedRevision(),
      });
      await writeSaved(queryClient, list.queryKey, (current) =>
        (current ?? []).map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      return updated;
    },
    stale: ({ kind }) => (kind === "download" ? [] : [list.queryKey, ...extraStaleKeys]),
    onSaved,
    onFailed: async (failure, { kind }) => {
      if (kind !== "save" || !isConflict(failure)) return;
      onConflict();
      try {
        await fetchFresh(queryClient, list);
      } catch {
        // Keep the draft and conflict state even if refreshing fails.
      }
    },
  });

  const actionError =
    change.error && !(change.input?.kind === "save" && isConflict(change.error))
      ? change.input?.kind === "remove"
        ? t`Could not remove`
        : change.input?.kind === "save"
          ? t`Could not save`
          : t`Could not load`
      : null;

  return { change, busy: change.pending, actionError };
}

/**
 * Each Space's shared memory, in Settings › Memory. Shown under a persistent "Shared memory"
 * heading + subtitle as clickable muted cards that open the editor in place.
 */
export function SharedNotesSettings({
  onOpenSpace,
}: {
  onOpenSpace?: (space: { id: string; name: string }) => void;
}) {
  const { t } = useLingui();
  const spaces = useOwnSpaces();
  if (spaces.length === 0) return null;
  const singleSpace = spaces.length === 1;
  return (
    <section className="space-y-3" data-testid="space-memory-documents">
      <div>
        <SectionHeading variant="heading">
          <Trans>Shared memory</Trans>
        </SectionHeading>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {singleSpace ? (
            <Trans>Every bot reads this memory and keeps it up to date.</Trans>
          ) : (
            <Trans>Every bot in a space reads its memory and keeps it up to date.</Trans>
          )}
        </p>
      </div>
      <SettingsGroup>
        {spaces.map((space) => (
          <SpaceRpcProvider key={space.id} spaceId={space.id}>
            <SharedNotesSpaceRow
              space={space}
              label={singleSpace ? t`Memory` : space.name}
              onOpen={() =>
                onOpenSpace?.(singleSpace ? { ...space, name: t`Shared memory` } : space)
              }
            />
          </SpaceRpcProvider>
        ))}
      </SettingsGroup>
    </section>
  );
}

function SharedNotesSpaceRow({
  space,
  label,
  onOpen,
}: {
  space: { id: string; name: string };
  label: string;
  onOpen: () => void;
}) {
  const queries = useSpaceQueries();
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const docs = listQuery.data ?? NO_DOCS;
  const primary = docs.find((doc) => doc.path === "MEMORY.md") ?? docs[0];
  let preview: string | null = primary ? memoryPreviewLine(primary.content) : null;
  if (!preview) {
    for (const doc of docs) {
      if (doc.id === primary?.id) continue;
      preview = memoryPreviewLine(doc.content);
      if (preview) break;
    }
  }

  return (
    <SettingsListRow
      label={
        <div className="min-w-0">
          <div className="truncate text-body font-medium text-foreground" dir="auto">
            {label}
          </div>
          {listQuery.isPending ? (
            <Skeleton className="mt-1.5 h-4 w-48" />
          ) : (
            <p className="mt-0.5 truncate text-body-sm text-muted-foreground" dir="auto">
              {listQuery.isError && docs.length === 0 ? (
                <Trans>Could not load</Trans>
              ) : (
                (preview ?? <Trans>Nothing remembered yet</Trans>)
              )}
            </p>
          )}
        </div>
      }
      labelTestId={`space-memory-${space.id}`}
      onClick={onOpen}
      className="min-h-14 gap-4 px-4 py-3 last:rounded-b-xl"
    >
      {docs.length > 1 ? (
        <span className="shrink-0 text-body-sm text-muted-foreground">
          <Plural value={docs.length} one="# memory" other="# memories" />
        </span>
      ) : null}
    </SettingsListRow>
  );
}

/**
 * Drill-in page for one Space's shared notes inside Settings › Memory. Opens directly into the
 * editor when a Space has a single note, or lists its notes when there are several.
 */
export function SpaceSharedNotesPage({
  space,
  onBack,
  onBusyChange,
}: {
  space: { id: string; name: string };
  onBack: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  return (
    <SpaceRpcProvider spaceId={space.id}>
      <SpaceSharedNotesPageContent space={space} onBack={onBack} onBusyChange={onBusyChange} />
    </SpaceRpcProvider>
  );
}

function isMainMemoryDocument(doc: MemoryDocument): boolean {
  return !isDeletableMemoryDocument(doc.path);
}

function isArchivedMemoryDocument(doc: MemoryDocument): boolean {
  const lower = doc.path.toLowerCase();
  return lower === "archive.md" || lower.includes("archive") || lower.startsWith("bots/");
}

function isMemoryEmpty(doc: MemoryDocument): boolean {
  return doc.content.trim().length === 0;
}

type BulkTarget = {
  docsToClear: MemoryDocument[];
  docsToRemove: MemoryDocument[];
};

function SpaceSharedNotesPageContent({
  space,
  onBack,
  onBusyChange,
}: {
  space: { id: string; name: string };
  onBack: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const queries = useSpaceQueries();
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const docs = listQuery.data ?? NO_DOCS;
  const labels = { main: t`Main memory`, archive: t`Archive` };

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editedDocId, setEditedDocId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loadedContent, setLoadedContent] = useState("");
  const [loadedRevision, setLoadedRevision] = useState<number | undefined>();
  const [conflicted, setConflicted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [confirmingNonMain, setConfirmingNonMain] = useState(false);
  const [mainWarning, setMainWarning] = useState<BulkTarget | null>(null);

  // Latch a lone document into selectedId so a background refresh adding a second document
  // does not yank the user out of an active draft back to the list.
  if (selectedId === null && docs.length === 1 && docs[0]) {
    setSelectedId(docs[0].id);
  }

  // Never fall back to another document when a selected document disappears mid-edit.
  const activeDoc =
    selectedId !== null
      ? (docs.find((doc) => doc.id === selectedId) ?? null)
      : docs.length === 1
        ? (docs[0] ?? null)
        : null;
  const showingList = docs.length > 1 && !activeDoc;

  if (activeDoc && editedDocId !== activeDoc.id) {
    setEditedDocId(activeDoc.id);
    setLoadedRevision(activeDoc.revision);
    setLoadedContent(activeDoc.content);
    setDraft(activeDoc.content);
    setConflicted(false);
    setConfirmingDelete(false);
  } else if (
    activeDoc &&
    editedDocId === activeDoc.id &&
    activeDoc.revision !== loadedRevision &&
    draft === loadedContent &&
    !conflicted
  ) {
    // Sync a newer revision from mount refetch when the user has not edited the draft yet.
    setLoadedRevision(activeDoc.revision);
    setLoadedContent(activeDoc.content);
    setDraft(activeDoc.content);
  }

  const {
    change,
    busy: docBusy,
    actionError,
  } = useMemoryDocumentActions({
    list,
    getDraft: () => draft,
    getExpectedRevision: () => loadedRevision,
    onSaved: (saved, { kind, doc }) => {
      if (kind === "save" && saved && editedDocId === saved.id) {
        setLoadedRevision(saved.revision);
        setLoadedContent(saved.content);
        setConflicted(false);
        setConfirmingDelete(false);
      } else if (kind === "remove") {
        if (selectedId === doc.id) setSelectedId(null);
        if (editedDocId === doc.id) setEditedDocId(null);
        setConfirmingDelete(false);
      }
    },
    onConflict: () => setConflicted(true),
  });

  const bulkChange = useSave({
    save: async (target: BulkTarget, rpc) => {
      const clearedIds = new Map<string, MemoryDocument>();
      const removedIds = new Set<string>();
      for (const doc of target.docsToClear) {
        const updated = await rpc.memory.update({
          documentId: doc.id,
          content: "",
          expectedRevision: doc.revision,
        });
        clearedIds.set(updated.id, updated);
      }
      for (const doc of target.docsToRemove) {
        await rpc.memory.remove({ documentId: doc.id });
        removedIds.add(doc.id);
      }
      await writeSaved(queryClient, list.queryKey, (current) =>
        (current ?? [])
          .filter((entry) => !removedIds.has(entry.id))
          .map((entry) => clearedIds.get(entry.id) ?? entry),
      );
      return target;
    },
    stale: [list.queryKey],
    onSaved: () => {
      setCheckedIds(new Set());
      setConfirmingNonMain(false);
      setMainWarning(null);
    },
    onFailed: () => {
      setMainWarning(null);
      setConfirmingNonMain(false);
    },
  });

  const busy = docBusy || bulkChange.pending;

  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const error =
    actionError ??
    (bulkChange.error ? t`Could not remove` : null) ??
    (listQuery.isError ? t`Could not load` : null);

  function handleBack() {
    if (busy) return;
    if (docs.length > 1 && activeDoc) {
      setSelectedId(null);
      setEditedDocId(null);
      setConflicted(false);
      setConfirmingDelete(false);
      change.reset();
      return;
    }
    onBack();
  }

  function remove(doc: MemoryDocument) {
    if (confirmingDelete) change.run({ kind: "remove", doc });
    else setConfirmingDelete(true);
  }

  const allPaths = docs.map((doc) => doc.path);
  const trimmedSearch = search.trim().toLowerCase();
  const filteredDocs = trimmedSearch
    ? docs.filter((doc) => {
        const title = memoryDocumentLabel(doc.path, labels, allPaths).toLowerCase();
        return (
          title.includes(trimmedSearch) ||
          doc.path.toLowerCase().includes(trimmedSearch) ||
          doc.content.toLowerCase().includes(trimmedSearch)
        );
      })
    : docs;

  const selectableDocs = filteredDocs.filter(
    (doc) => !isMainMemoryDocument(doc) || !isMemoryEmpty(doc),
  );
  const activeCheckedIds = new Set(
    docs
      .filter(
        (doc) => checkedIds.has(doc.id) && (!isMainMemoryDocument(doc) || !isMemoryEmpty(doc)),
      )
      .map((doc) => doc.id),
  );
  const selectedInView = selectableDocs.filter((doc) => activeCheckedIds.has(doc.id));
  const allVisibleSelected =
    selectableDocs.length > 0 && selectedInView.length === selectableDocs.length;
  const someVisibleSelected = selectedInView.length > 0 && !allVisibleSelected;

  const selectedDocs = docs.filter((doc) => activeCheckedIds.has(doc.id));
  const selectedHasMain = selectedDocs.some(
    (doc) => isMainMemoryDocument(doc) && !isMemoryEmpty(doc),
  );
  const populatedDocs = docs.filter((doc) => !isMainMemoryDocument(doc) || !isMemoryEmpty(doc));

  function toggleRow(id: string) {
    setConfirmingNonMain(false);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setConfirmingNonMain(false);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const doc of selectableDocs) next.delete(doc.id);
      } else {
        for (const doc of selectableDocs) next.add(doc.id);
      }
      return next;
    });
  }

  function applyPreset(preset: "all" | "non-main" | "archived" | "none") {
    setConfirmingNonMain(false);
    if (preset === "none") {
      setCheckedIds(new Set());
      return;
    }
    const next = new Set<string>();
    for (const doc of docs) {
      if (preset === "all") {
        if (!isMainMemoryDocument(doc) || !isMemoryEmpty(doc)) next.add(doc.id);
      } else if (preset === "non-main") {
        if (!isMainMemoryDocument(doc)) next.add(doc.id);
      } else if (preset === "archived") {
        if (!isMainMemoryDocument(doc) && isArchivedMemoryDocument(doc)) next.add(doc.id);
      }
    }
    setCheckedIds(next);
  }

  function buildTarget(targetDocs: readonly MemoryDocument[]): BulkTarget {
    return {
      docsToClear: targetDocs.filter((doc) => isMainMemoryDocument(doc) && !isMemoryEmpty(doc)),
      docsToRemove: targetDocs.filter((doc) => !isMainMemoryDocument(doc)),
    };
  }

  function requestDeleteSelected() {
    if (selectedDocs.length === 0) return;
    const target = buildTarget(selectedDocs);
    if (target.docsToClear.length > 0) {
      setMainWarning(target);
      return;
    }
    if (!confirmingNonMain) {
      setConfirmingNonMain(true);
      return;
    }
    bulkChange.run(target);
  }

  function requestWipeAll() {
    if (populatedDocs.length === 0) return;
    const target = buildTarget(populatedDocs);
    if (target.docsToClear.length > 0) {
      setMainWarning(target);
      return;
    }
    bulkChange.run(target);
  }

  function requestClearMain(doc: MemoryDocument) {
    if (isMemoryEmpty(doc)) return;
    setMainWarning({ docsToClear: [doc], docsToRemove: [] });
  }

  const pageTitle =
    docs.length > 1 && activeDoc
      ? memoryDocumentLabel(activeDoc.path, labels, allPaths)
      : space.name;
  const pageSubtitle =
    docs.length > 1 && activeDoc ? (
      space.name
    ) : space.name === t`Shared memory` ? undefined : (
      <Trans>Shared memory</Trans>
    );

  return (
    <section className="space-y-6" data-testid="space-memory-documents">
      <SettingsPageHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        onBack={handleBack}
        trailing={
          activeDoc ? (
            <Tooltip>
              <TooltipTrigger
                render={<Button variant="ghost" size="icon" disabled={busy} />}
                aria-label={t`Download`}
                onClick={() => change.run({ kind: "download", doc: activeDoc })}
              >
                <Download className="size-4" />
              </TooltipTrigger>
              <TooltipContent>
                <Trans>Download</Trans>
              </TooltipContent>
            </Tooltip>
          ) : null
        }
      />

      {error ? <Notice tone="error">{error}</Notice> : null}
      {conflicted ? (
        <Notice tone="error">
          <Trans>Document changed. Reopen to edit the latest version.</Trans>
        </Notice>
      ) : null}

      {listQuery.isPending ? (
        <SettingsCard>
          <Skeleton className="h-24 w-full" />
        </SettingsCard>
      ) : showingList ? (
        <div className="space-y-3">
          {/* Command bar: master checkbox, selection presets, filter, bulk delete / wipe all */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-2">
            <div className="flex items-center">
              <div className="flex items-center justify-center rounded-md px-1.5 py-1 hover:bg-muted">
                <Checkbox
                  aria-label={t`Select all memories`}
                  checked={allVisibleSelected}
                  indeterminate={someVisibleSelected}
                  disabled={busy || selectableDocs.length === 0}
                  onCheckedChange={toggleAllVisible}
                />
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground"
                      disabled={busy}
                      aria-label={t`Selection presets`}
                    />
                  }
                >
                  <ChevronDown className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                  <DropdownMenuItem onClick={() => applyPreset("all")}>
                    <Trans>All (incl. Main)</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => applyPreset("non-main")}>
                    <Trans>Everything except Main</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => applyPreset("archived")}>
                    <Trans>Archived only</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => applyPreset("none")}>
                    <Trans>Clear selection</Trans>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="min-w-[140px] flex-1">
              <ListSearchInput
                query={search}
                setQuery={setSearch}
                label={t`Filter memories`}
                placeholder={t`Filter memories…`}
              />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {selectedDocs.length > 0 ? (
                confirmingNonMain && !selectedHasMain ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={requestDeleteSelected}
                    >
                      <Trans>Confirm delete ({selectedDocs.length})</Trans>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => setConfirmingNonMain(false)}
                    >
                      <Trans>Cancel</Trans>
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="destructive-secondary"
                    size="sm"
                    disabled={busy}
                    onClick={requestDeleteSelected}
                  >
                    <Trash2 data-icon="inline-start" className="size-3.5" />
                    {selectedHasMain ? (
                      <Trans>Wipe {selectedDocs.length} (incl. Main)</Trans>
                    ) : (
                      <Trans>Delete {selectedDocs.length}</Trans>
                    )}
                  </Button>
                )
              ) : populatedDocs.length > 0 ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={requestWipeAll}
                >
                  <Trash2 data-icon="inline-start" className="size-3.5" />
                  <Trans>Wipe all</Trans>
                </Button>
              ) : null}
            </div>
          </div>

          {filteredDocs.length === 0 ? (
            <SettingsCard>
              <p className="text-body-sm text-muted-foreground">
                <Trans>No memories match your filter.</Trans>
              </p>
            </SettingsCard>
          ) : (
            <SettingsGroup>
              {filteredDocs.map((doc) => {
                const isMain = isMainMemoryDocument(doc);
                const emptyMain = isMain && isMemoryEmpty(doc);
                const isArchived = !isMain && isArchivedMemoryDocument(doc);
                const checked = activeCheckedIds.has(doc.id);
                const preview = memoryPreviewLine(doc.content);
                const title = memoryDocumentLabel(doc.path, labels, allPaths);
                return (
                  <div
                    key={doc.id}
                    className={cn(
                      "flex min-h-14 items-center gap-3 border-b border-border/60 px-3.5 py-2.5 transition-colors last:border-b-0 last:rounded-b-xl",
                      isMain ? "bg-amber-500/5 hover:bg-amber-500/10" : "hover:bg-muted/50",
                      checked && "bg-muted/60",
                      busy && "pointer-events-none opacity-50",
                    )}
                  >
                    <Checkbox
                      aria-label={t`Select ${title}`}
                      checked={checked}
                      disabled={busy || emptyMain}
                      onCheckedChange={() => toggleRow(doc.id)}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setSelectedId(doc.id)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "truncate text-body font-medium",
                            emptyMain ? "text-muted-foreground" : "text-foreground",
                          )}
                          dir="auto"
                        >
                          {title}
                        </span>
                        <span className="hidden truncate font-mono text-label text-muted-foreground/75 sm:inline">
                          {doc.path}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "mt-0.5 truncate text-body-sm",
                          emptyMain ? "italic text-muted-foreground/75" : "text-muted-foreground",
                        )}
                        dir="auto"
                      >
                        {emptyMain ? (
                          <Trans>Empty — nothing loaded into new bots</Trans>
                        ) : (
                          (preview ?? <Trans>Nothing remembered yet</Trans>)
                        )}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      {isMain ? (
                        <Badge
                          variant="outline"
                          className="border-amber-500/35 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        >
                          <Trans>CORE · CLEARS</Trans>
                        </Badge>
                      ) : isArchived ? (
                        <Badge variant="outline" className="text-muted-foreground">
                          <Trans>ARCHIVED</Trans>
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          <Trans>DELETABLE</Trans>
                        </Badge>
                      )}
                      {isMain && !emptyMain ? (
                        <Button
                          type="button"
                          variant="destructive-secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => requestClearMain(doc)}
                        >
                          <Trans>Delete</Trans>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </SettingsGroup>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-label text-muted-foreground">
            <span>
              {selectedDocs.length > 0 ? (
                selectedHasMain ? (
                  <Trans>{selectedDocs.length} selected (includes Main memory)</Trans>
                ) : (
                  <Trans>{selectedDocs.length} selected</Trans>
                )
              ) : (
                <Plural
                  value={populatedDocs.length}
                  one="# populated memory"
                  other="# populated memories"
                />
              )}
            </span>
            <span>
              <Trans>Use the arrow next to the checkbox for bulk presets</Trans>
            </span>
          </div>
        </div>
      ) : !activeDoc ? (
        error ? null : (
          <SettingsCard>
            <p className="text-body-sm text-muted-foreground">
              <Trans>Nothing remembered yet</Trans>
            </p>
          </SettingsCard>
        )
      ) : (
        <div>
          <Textarea
            key={activeDoc.id}
            aria-label={pageTitle}
            autoFocus={docs.length > 1}
            disabled={busy}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={Math.min(18, Math.max(6, draft.split("\n").length + 2))}
            className="w-full bg-background text-body leading-relaxed"
            dir="auto"
          />
          <FormActions
            className="mt-4"
            destructive={
              isDeletableMemoryDocument(activeDoc.path) ? (
                <Button
                  variant="destructive-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => remove(activeDoc)}
                >
                  <Trash2 data-icon="inline-start" />
                  {confirmingDelete ? <Trans>Confirm delete</Trans> : <Trans>Delete</Trans>}
                </Button>
              ) : null
            }
          >
            <Button
              variant="secondary"
              type="button"
              disabled={busy || conflicted || draft === activeDoc.content}
              onClick={() => change.run({ kind: "save", doc: activeDoc })}
            >
              <Trans>Save</Trans>
            </Button>
          </FormActions>
        </div>
      )}

      {mainWarning ? (
        <ConfirmDialog
          onCancel={() => setMainWarning(null)}
          title={t`Are you sure you want to delete main memory?`}
          description={t`Main memory is loaded by every new bot you create. Deleting it clears MEMORY.md so future bots start completely fresh. This cannot be undone.`}
          busy={busy}
          onConfirm={() => bulkChange.run(mainWarning)}
          confirmLabel={
            mainWarning.docsToRemove.length > 0
              ? t`Yes, wipe main + ${mainWarning.docsToRemove.length}`
              : t`Yes, delete main memory`
          }
        >
          <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-body-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                <Trans>Main memory (MEMORY.md)</Trans>
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                <Trans>Will be cleared</Trans>
              </span>
            </div>
            {mainWarning.docsToRemove.length > 0 ? (
              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 text-muted-foreground">
                <span>
                  <Trans>Other selected memories</Trans>
                </span>
                <span className="text-destructive">
                  <Plural
                    value={mainWarning.docsToRemove.length}
                    one="# permanently deleted"
                    other="# permanently deleted"
                  />
                </span>
              </div>
            ) : null}
          </div>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
