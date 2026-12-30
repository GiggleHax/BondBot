import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AgentSkill,
  AgentSkillCatalogEntry,
  MemoryDocument,
  MemoryScope,
} from "@rakazo/contracts";
import {
  isDeletableMemoryDocument,
  isEmptyBotMemory,
  omittedMemoryKilobytes,
} from "@rakazo/contracts/bot-memory";
import { activeOrganizationForSpace, canShareWithOrganization, sortOwnSkills } from "@rakazo/core";
import { fetchFresh } from "@rakazo/core/query";
import {
  Badge,
  Button,
  Checkbox,
  Field,
  FieldLabel,
  FormActions,
  Input,
  SectionHeading,
  Skeleton,
  Textarea,
  toast,
} from "@rakazo/ui-web";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rakazo/ui-web/components/ui/tooltip";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Download, Globe, Lock, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import {
  AvailabilityControl,
  AvailabilityLabel,
  reachesOtherSpaces,
  useOwnSpaces,
} from "../../components/integrations/space-availability";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { errorText } from "../../lib/query/user-error";
import { useOrganizations } from "../../lib/spaces/organizations";
import {
  memoryDocumentLabel,
  useMemoryDocumentActions,
} from "../settings/notes/SharedNotesSettings";

const NO_DOCS: MemoryDocument[] = [];
const NO_SKILLS: AgentSkillCatalogEntry[] = [];

const fieldClass =
  "mt-2 w-full bg-background font-mono text-body-sm leading-relaxed md:text-body-sm";

function rowClass(open: boolean): string {
  return `h-auto w-full justify-start whitespace-normal px-2.5 py-2.5 text-start ${open ? "bg-muted" : ""}`;
}

/**
 * Bot memory. Skills belong to the person in a space, not to one bot, so they live in
 * the Skills dialog; memory shared across bots lives in the Memory settings overlay.
 */
export function KnowledgeSection({
  botId,
  privateChats = false,
  canEditBotMemory = true,
}: {
  botId: string;
  privateChats?: boolean;
  canEditBotMemory?: boolean;
}) {
  return (
    <>
      {privateChats ? (
        <MemoryDocumentList
          key={`${botId}-member`}
          input={{ botId, scope: "member" }}
          testId="bot-member-memory"
          label={<Trans>Your private memory</Trans>}
          compact
        />
      ) : null}
      <MemoryDocumentList
        key={botId}
        input={{ botId, scope: "bot" }}
        testId="bot-knowledge-memory"
        label={privateChats ? <Trans>Bot memory</Trans> : undefined}
        readOnly={!canEditBotMemory}
        compact
      />
    </>
  );
}

function MemoryDocumentList({
  input,
  testId,
  label,
  compact = false,
  readOnly = false,
}: {
  input: { botId?: string; scope: MemoryScope };
  testId: string;
  label?: ReactNode;
  compact?: boolean;
  readOnly?: boolean;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queryClient = useQueryClient();
  const queries = useSpaceQueries();
  const list = queries.memory.list.queryOptions({ input });
  // Bots write memory as they run, so every open refreshes behind the cached list.
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const docs = listQuery.data ?? NO_DOCS;
  const loading = listQuery.isPending;
  const budgetInput = input.scope === "bot" && input.botId ? { botId: input.botId } : null;
  const budgetOptions = budgetInput
    ? queries.memory.budget.queryOptions({ input: budgetInput })
    : null;
  const budgetQuery = useQuery(
    budgetOptions ?? { queryKey: ["memory-budget", "none"], queryFn: skipToken },
  );
  const budget = budgetInput && budgetQuery.data ? budgetQuery.data : null;
  const kb = budget ? omittedMemoryKilobytes(budget) : 0;
  const [showAll, setShowAll] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [newContent, setNewContent] = useState("");
  const [extraBusy, setExtraBusy] = useState(false);
  // Once shown, memory stays visible while the panel is open, even if emptied.
  const [memoryShown, setMemoryShown] = useState(false);
  const memoryVisible = memoryShown || creatingNote || docs.some((doc) => !isEmptyBotMemory(doc));
  if (memoryVisible && !memoryShown) setMemoryShown(true);
  const [loaded, setLoaded] = useState<MemoryDocument | null>(null);
  const [draft, setDraft] = useState("");
  const [conflicted, setConflicted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { change, busy, actionError } = useMemoryDocumentActions({
    list,
    extraStaleKeys: budgetOptions ? [budgetOptions.queryKey] : [],
    getDraft: () => draft,
    getExpectedRevision: () => loaded?.revision,
    onSaved: (_saved, { kind }) => {
      if (kind !== "download") closeDoc();
    },
    onConflict: () => {
      setConfirmingDelete(false);
      setConflicted(true);
    },
  });
  const error = actionError ?? (listQuery.isError ? t`Could not load` : null);

  const latest = loaded && docs.find((doc) => doc.id === loaded.id);
  if (loaded && latest && latest.revision !== loaded.revision && !conflicted) {
    setConfirmingDelete(false);
    if (draft === loaded.content) {
      setLoaded(latest);
      setDraft(latest.content);
    } else {
      setConflicted(true);
    }
  }

  function openDoc(doc: MemoryDocument) {
    setLoaded(doc);
    setConflicted(false);
    setDraft(doc.content);
    change.reset();
    setConfirmingDelete(false);
  }

  function closeDoc() {
    setLoaded(null);
    setConflicted(false);
    setConfirmingDelete(false);
  }

  function remove(doc: MemoryDocument) {
    if (confirmingDelete) change.run({ kind: "remove", doc });
    else setConfirmingDelete(true);
  }

  async function createNewNote() {
    if (!newPath.trim() || input.scope === "member") return;
    setExtraBusy(true);
    try {
      await rpc.memory.create({
        scope: input.scope,
        botId: input.botId,
        path: newPath.trim(),
        content: newContent,
      });
      setCreatingNote(false);
      setNewPath("");
      setNewContent("");
      await queryClient.invalidateQueries({ queryKey: queries.memory.list.key() });
      if (budgetOptions) await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey });
    } catch (err) {
      toast.error(errorText(err, "Could not create memory note"));
    } finally {
      setExtraBusy(false);
    }
  }

  async function moveDocScope(doc: MemoryDocument, targetScope: "bot" | "user") {
    setExtraBusy(true);
    try {
      await rpc.memory.setScope({
        documentId: doc.id,
        targetScope,
        botId: targetScope === "bot" ? input.botId : undefined,
      });
      closeDoc();
      await queryClient.invalidateQueries({ queryKey: queries.memory.list.key() });
      if (budgetOptions) await queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey });
      toast.success(
        targetScope === "user"
          ? `Moved ${doc.path} to Shared Space memory`
          : `Moved ${doc.path} to private bot memory`,
      );
    } catch (err) {
      toast.error(errorText(err, "Could not change memory scope"));
    } finally {
      setExtraBusy(false);
    }
  }

  const canCreateNote = !readOnly && input.scope !== "member";
  if (compact && !memoryVisible && !error && !canCreateNote) return null;
  return (
    <section className={compact ? "mt-6" : undefined}>
      {compact ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <SectionHeading variant="label">{label ?? <Trans>Memory</Trans>}</SectionHeading>
          {canCreateNote ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || extraBusy}
              onClick={() => setCreatingNote((open) => !open)}
            >
              <Plus size={12} aria-hidden="true" />
              New note
            </Button>
          ) : null}
        </div>
      ) : null}
      <div data-testid={testId} className="overflow-hidden rounded-xl bg-muted/50">
        {creatingNote ? (
          <div className="space-y-2 border-b border-border p-4">
            <Input
              aria-label="Note filename"
              placeholder="e.g. dmca-checklist.md"
              value={newPath}
              disabled={extraBusy}
              onChange={(event) => setNewPath(event.target.value)}
              className="bg-background font-mono text-body-sm"
            />
            <Textarea
              aria-label="Note content"
              placeholder="Write durable notes for this bot…"
              value={newContent}
              disabled={extraBusy}
              onChange={(event) => setNewContent(event.target.value)}
              rows={4}
              className="w-full bg-background font-mono text-body-sm"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={extraBusy}
                onClick={() => {
                  setCreatingNote(false);
                  setNewPath("");
                  setNewContent("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={extraBusy || !newPath.trim()}
                onClick={() => void createNewNote()}
              >
                Create note
              </Button>
            </div>
          </div>
        ) : null}
        {error ? <div className="px-4 pt-3 pb-1 text-body-sm text-destructive">{error}</div> : null}
        {kb > 0 ? (
          <p
            className="px-4 pt-3 pb-1 text-body-sm text-muted-foreground"
            data-testid="memory-budget-note"
          >
            {t`About ${kb} KB of memory no longer reaches the bot.`}
          </p>
        ) : null}
        {conflicted ? (
          <div className="px-4 pt-3 pb-1 text-body-sm text-destructive">
            <Trans>Document changed. Reopen to edit the latest version.</Trans>
          </div>
        ) : null}
        {loading ? (
          <div className="p-4">
            <Skeleton className="h-9 w-full" />
          </div>
        ) : null}
        {!compact && !loading && docs.length === 0 && !error ? (
          <div className="px-4 py-3 text-body-sm text-muted-foreground">
            <Trans>Nothing remembered yet</Trans>
          </div>
        ) : null}
        <div>
          {(compact && !showAll ? docs.slice(0, 5) : docs).map((doc) => {
            const isOpen = loaded?.id === doc.id;
            const title = memoryDocumentLabel(
              doc.path,
              {
                main: t`Main memory`,
                archive: t`Archive`,
              },
              docs.map((entry) => entry.path),
            );
            return (
              <div key={doc.id} className="border-b border-border last:border-0">
                <div className="flex items-center gap-2 pe-2 transition-colors duration-150 hover:bg-accent/50">
                  <button
                    type="button"
                    disabled={busy}
                    aria-expanded={isOpen}
                    onClick={() => (isOpen ? closeDoc() : openDoc(doc))}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2.5 ps-4 pe-2 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                  >
                    <ChevronRight
                      className={`size-4 shrink-0 text-muted-foreground transition-transform duration-150 rtl:rotate-180 ${isOpen ? "rotate-90 rtl:rotate-90" : ""}`}
                      aria-hidden
                    />
                    <span
                      className="min-w-0 truncate text-body font-normal text-foreground"
                      dir="auto"
                    >
                      {title}
                    </span>
                  </button>
                  <Tooltip>
                    <TooltipTrigger
                      render={<Button variant="ghost" size="icon" disabled={busy} />}
                      aria-label={t`Download`}
                      onClick={() => change.run({ kind: "download", doc })}
                    >
                      <Download className="size-4" />
                    </TooltipTrigger>
                    <TooltipContent>
                      <Trans>Download</Trans>
                    </TooltipContent>
                  </Tooltip>
                </div>
                {isOpen ? (
                  <div className="px-4 pb-4 pt-1">
                    <Textarea
                      aria-label={title}
                      disabled={busy}
                      readOnly={readOnly}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      rows={Math.min(16, Math.max(4, draft.split("\n").length + 1))}
                      className="w-full bg-background font-mono text-body-sm leading-relaxed md:text-body-sm"
                      dir="auto"
                    />
                    {readOnly ? null : (
                      <FormActions
                        className="mt-3"
                        destructive={
                          isDeletableMemoryDocument(doc.path) ? (
                            <Button
                              variant="ghost"
                              type="button"
                              disabled={busy || conflicted}
                              onClick={() => remove(doc)}
                              size="sm"
                              className="text-destructive"
                            >
                              {confirmingDelete ? (
                                <Trans>Confirm delete</Trans>
                              ) : (
                                <Trans>Delete</Trans>
                              )}
                            </Button>
                          ) : null
                        }
                      >
                        <Button
                          variant="ghost"
                          type="button"
                          disabled={busy || extraBusy}
                          onClick={closeDoc}
                          size="sm"
                        >
                          <Trans>Cancel</Trans>
                        </Button>
                        {isDeletableMemoryDocument(doc.path) && doc.scope === "bot" ? (
                          <Button
                            variant="ghost"
                            type="button"
                            disabled={busy || extraBusy}
                            onClick={() => void moveDocScope(doc, "user")}
                            size="sm"
                          >
                            <Globe size={13} aria-hidden="true" />
                            Share to Space
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          type="button"
                          disabled={busy || extraBusy || conflicted || draft === doc.content}
                          onClick={() => change.run({ kind: "save", doc })}
                        >
                          <Trans>Save</Trans>
                        </Button>
                      </FormActions>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        {compact && docs.length > 5 && !showAll ? (
          <div className="px-2 py-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-muted-foreground"
              onClick={() => setShowAll(true)}
            >
              <Trans>Show more</Trans>
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SkillSourceBadge({ source }: { source: AgentSkillCatalogEntry["source"] }) {
  if (source !== "builtin" && source !== "plugin") return null;
  return (
    <Badge
      variant="secondary"
      className="rounded-full px-1.5 py-0 text-caption font-normal text-muted-foreground"
    >
      {source === "builtin" ? <Trans>Built-in</Trans> : <Trans>Plugin</Trans>}
    </Badge>
  );
}

const NEW_SKILL_TEMPLATE = `---
name: my-skill
description: What this skill does and when the agent should use it.
---

Steps the agent should follow.
`;

/** Your own skills in this space, plus the built-in ones; plugin skills are listed by plugin. */
export function AgentSkills({
  onCreateWithChat,
  hideCreateButton = false,
  hasExternalSkills = false,
  createRequest = 0,
}: {
  onCreateWithChat?: () => void;
  hideCreateButton?: boolean;
  hasExternalSkills?: boolean;
  /** Incrementing this opens the inline new-skill editor when controlled by a parent menu. */
  createRequest?: number;
} = {}) {
  const organizationList = useOrganizations();
  const canShare = canShareWithOrganization(activeOrganizationForSpace(organizationList));
  const organizationScopeId = useId();
  const [forOrganization, setForOrganization] = useState(false);

  const rpc = useSpaceRpc();
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  // The same list the composer offers as skill mentions, so a change here shows there at once.
  const list = queries.agentSkills.list.queryOptions();
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const skills = sortOwnSkills(listQuery.data ?? NO_SKILLS);
  const loading = listQuery.isPending;
  const [open, setOpen] = useState<AgentSkill | null>(null);
  const source =
    open?.source === "builtin" ? t`Built-in` : open?.source === "plugin" ? t`Plugin` : t`Custom`;
  const addedAt = open && open.source !== "builtin" ? Date.parse(open.createdAt) : NaN;
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState<string | null>(null);
  const error = actionError ?? (listQuery.isError ? t`Could not load` : null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const selection = useRef(0);
  const spaceCount = useOwnSpaces().length;

  async function refresh() {
    return fetchFresh(queryClient, list);
  }

  useEffect(
    () => () => {
      selection.current += 1;
    },
    [],
  );

  const handledCreateRequest = useRef(createRequest);
  const editorStateRef = useRef({ busy, creating, open: Boolean(open) });
  editorStateRef.current = { busy, creating, open: Boolean(open) };

  useEffect(() => {
    if (createRequest <= handledCreateRequest.current) return;
    handledCreateRequest.current = createRequest;
    const state = editorStateRef.current;
    if (state.busy || state.creating || state.open) return;
    selection.current += 1;
    setOpen(null);
    setForOrganization(false);
    setCreating(true);
    setConfirmingDelete(false);
    setDraft(NEW_SKILL_TEMPLATE);
    setError(null);
  }, [createRequest]);

  async function openSkill(entry: AgentSkillCatalogEntry) {
    if (busy) return;
    const current = ++selection.current;
    setCreating(false);
    setConfirmingDelete(false);
    setError(null);
    try {
      const skill = await rpc.agentSkills.get({ skillId: entry.id });
      // A slower response must not clobber a newer selection or a fresh draft.
      if (current !== selection.current) return;
      setOpen(skill);
      setDraft(skill.content);
    } catch {
      if (current !== selection.current) return;
      setError(t`Could not load skill`);
    }
  }

  async function save() {
    if (busy || !draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (creating) {
        await rpc.agentSkills.create({
          content: draft,
          ...(forOrganization ? { organization: true } : {}),
        });
      } else if (open) {
        await rpc.agentSkills.update({ skillId: open.id, content: draft });
      }
      setOpen(null);
      setCreating(false);
      setConfirmingDelete(false);
      try {
        await refresh();
      } catch {
        setError(t`Could not load`);
      }
    } catch {
      setError(t`Could not save skill`);
    } finally {
      setBusy(false);
    }
  }

  async function remove(skill: AgentSkill) {
    if (busy) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    const skillId = skill.id;
    setBusy(true);
    setError(null);
    try {
      await rpc.agentSkills.remove({ skillId });
      if (open?.id === skillId) {
        setOpen(null);
        setConfirmingDelete(false);
      }
      try {
        await refresh();
      } catch {
        setError(t`Could not load`);
      }
    } catch {
      setError(t`Could not delete skill`);
    } finally {
      setBusy(false);
    }
  }

  const editorOpen = creating || open;
  return (
    <div data-testid="bot-knowledge-skills">
      {error ? <div className="px-2.5 pb-2 text-body-sm text-destructive">{error}</div> : null}
      {loading ? <Skeleton className="h-10 w-full" /> : null}
      {!loading && skills.length === 0 && !hasExternalSkills && !editorOpen && !error ? (
        <div className="px-2.5 py-1 text-body text-muted-foreground">
          <Trans>No skills yet</Trans>
        </div>
      ) : null}
      {!editorOpen
        ? skills.map((entry) => (
            <Button
              variant="ghost"
              key={entry.id}
              type="button"
              disabled={busy}
              onClick={() => void openSkill(entry)}
              className={`${rowClass(false)} -mx-2.5 w-[calc(100%+1.25rem)] block`}
            >
              <span className="flex w-full items-center justify-between gap-3">
                <span className="min-w-0 truncate text-body font-normal text-foreground" dir="auto">
                  {entry.name}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {entry.botId ? (
                    <Badge
                      variant="secondary"
                      className="rounded-full px-1.5 py-0 text-caption font-normal text-muted-foreground"
                    >
                      <Lock size={10} className="me-1" aria-hidden="true" />
                      Private
                    </Badge>
                  ) : null}
                  <AvailabilityLabel availability={entry.availability} />
                  {entry.organization ? (
                    <Trans>Organization</Trans>
                  ) : (
                    <SkillSourceBadge source={entry.source} />
                  )}
                </span>
              </span>
              <span className="mt-0.5 block truncate text-body-sm text-muted-foreground" dir="auto">
                {entry.description}
              </span>
            </Button>
          ))
        : null}
      {creating && (canShare || forOrganization) ? (
        <Field orientation="horizontal" className="mb-3">
          <Checkbox
            id={organizationScopeId}
            checked={forOrganization}
            onCheckedChange={setForOrganization}
            disabled={busy}
          />
          <FieldLabel htmlFor={organizationScopeId}>
            <Trans>Share with organization</Trans>
          </FieldLabel>
        </Field>
      ) : null}
      {editorOpen ? (
        <div className="pb-2">
          {open ? (
            <div className="flex min-h-7 items-center gap-2">
              <div className="min-w-0 truncate text-body font-normal text-foreground" dir="auto">
                {open.name}
              </div>
              {open.organization ? <Trans>Organization</Trans> : null}
              {open.source === "user" && !open.organization ? (
                <div className="ms-auto flex items-center gap-1.5">
                  {open.botId ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={busy}
                      onClick={() => {
                        setBusy(true);
                        void rpc.agentSkills
                          .update({ skillId: open.id, botId: null })
                          .then(async (updated) => {
                            setOpen(updated);
                            await refresh();
                            toast.success(`Shared "${updated.name}" with the Space`);
                          })
                          .catch((err: unknown) =>
                            toast.error(errorText(err, "Could not share skill")),
                          )
                          .finally(() => setBusy(false));
                      }}
                    >
                      <Globe size={12} aria-hidden="true" />
                      Share to Space
                    </Button>
                  ) : null}
                  <AvailabilityControl
                    kind="skill"
                    id={open.id}
                    availability={open.availability}
                    onChanged={async () => {
                      // Another skill may have been opened while this was saving; leave it alone.
                      const opened = selection.current;
                      // Narrowed away from this space, the skill can no longer be read here.
                      const here = (await refresh()).some((entry) => entry.id === open.id);
                      if (selection.current !== opened) return;
                      if (!here) {
                        selection.current += 1;
                        setOpen(null);
                        return;
                      }
                      const fresh = await rpc.agentSkills.get({ skillId: open.id });
                      if (selection.current === opened) setOpen(fresh);
                    }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          {open ? (
            <div className="mb-2 flex flex-wrap gap-x-3 text-caption text-muted-foreground">
              <span>
                <Trans>Source: {source}</Trans>
              </span>
              {Number.isFinite(addedAt) ? (
                <span>
                  <Trans>
                    Added:{" "}
                    <time dateTime={open.createdAt}>
                      {new Date(addedAt).toLocaleDateString(i18n.locale || undefined, {
                        dateStyle: "medium",
                      })}
                    </time>
                  </Trans>
                </span>
              ) : null}
            </div>
          ) : null}
          <Textarea
            aria-label="SKILL.md"
            disabled={busy}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={Math.min(20, Math.max(8, draft.split("\n").length + 1))}
            readOnly={Boolean(open?.readOnly)}
            className={fieldClass}
            dir="auto"
          />
          <FormActions
            className="mt-3"
            destructive={
              open && (!open.readOnly || open.source === "builtin") ? (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  disabled={busy}
                  onClick={() => void remove(open)}
                  className={
                    confirmingDelete ? "bg-destructive/10 text-destructive" : "text-destructive"
                  }
                >
                  {confirmingDelete ? (
                    open.source === "builtin" ? (
                      <Trans>Confirm removal</Trans>
                    ) : reachesOtherSpaces(open.availability, spaceCount) ? (
                      <Trans>Remove from every space?</Trans>
                    ) : (
                      <Trans>Confirm delete</Trans>
                    )
                  ) : open.source === "builtin" ? (
                    <Trans>Remove</Trans>
                  ) : (
                    <Trans>Delete</Trans>
                  )}
                </Button>
              ) : null
            }
          >
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => {
                selection.current += 1;
                setOpen(null);
                setCreating(false);
                setConfirmingDelete(false);
              }}
              className="text-muted-foreground"
            >
              {open?.readOnly ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
            </Button>
            {!open?.readOnly ? (
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={busy || !draft.trim() || (!creating && draft === open?.content)}
                onClick={() => void save()}
              >
                <Trans>Save</Trans>
              </Button>
            ) : null}
          </FormActions>
        </div>
      ) : hideCreateButton ? null : (
        <Button
          variant="ghost"
          type="button"
          disabled={busy}
          onClick={() => {
            if (onCreateWithChat) {
              onCreateWithChat();
              return;
            }
            selection.current += 1;
            setOpen(null);
            setForOrganization(false);
            setCreating(true);
            setConfirmingDelete(false);
            setDraft(NEW_SKILL_TEMPLATE);
            setError(null);
          }}
          className="-mx-2.5 mt-2 h-auto min-h-11 w-[calc(100%+1.25rem)] justify-between px-2.5 py-2.5 text-body font-normal text-foreground"
        >
          <Trans>New skill</Trans>
          <Plus aria-hidden="true" className="size-4 text-muted-foreground" />
        </Button>
      )}
    </div>
  );
}
