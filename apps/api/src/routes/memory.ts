import { ORPCError } from "@orpc/server";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import {
  buildAgentMemoryPrompt,
  isScratchpadStatus,
  latestEndedDate,
  listScratchpadItems,
  mapScratchpadItem,
  memoryProviderDescriptors,
  readAgentMemory,
  reviewMemorySuggestion,
} from "@rakazo/adapters";
import type { Actor, SettingsScope } from "@rakazo/contracts";
import {
  isDeletableMemoryDocument,
  MEMORY_ARCHIVE_PATH,
  MEMORY_INDEX_PATH,
  resolveBotContextPolicy,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import {
  accountPreferencesChangesScope,
  assertCanChangeBot,
  assertCanChangeLockedBot,
  ChatMovedError,
  canViewBot,
  conversationModeOf,
  IsolationError,
  isPrivateBot,
  listMemorySuggestions,
  lockBotForSettings,
  safeIsSpaceOwner,
  visibleBotWhere,
} from "@rakazo/db";
import {
  disconnectMemoryProvider,
  persistMemoryProviderConfig,
  readMemoryProviderConfig,
  updateMemoryProviderConfig,
  updateMemoryProviderDefaultScope,
} from "../integrations/memory-provider-config.js";
import type { RouterContext } from "./context.js";

export function memoryRoutes(ctx: RouterContext) {
  const { deps, repos, taughtSkills, agentSkills, authed } = ctx;
  const memoryChanged = (actor: Actor, scope: SettingsScope | undefined) =>
    Promise.all([
      deps.events.publishSpaceChange?.(accountPreferencesChangesScope(actor.userId), "memory"),
      scope === "account" ? undefined : deps.events.publishSpaceChange?.(actor.spaceId, "memory"),
    ]);
  const memoryDocumentChanged = (actor: Actor, scope: "bot" | "user" | "member") =>
    deps.events?.publishSpaceChange?.(
      scope === "member" ? accountPreferencesChangesScope(actor.userId) : actor.spaceId,
      "memory",
    );
  const memoryContext = (actor: Actor, botId?: string, signal?: AbortSignal) => ({
    operationId: "mem",
    traceId: "mem",
    spaceId: actor.spaceId,
    userId: actor.userId,
    ...(botId ? { botId } : {}),
    signal: signal ?? new AbortController().signal,
  });

  async function editableScratchpadItem(
    tx: Prisma.TransactionClient,
    actor: Actor,
    itemId: string,
  ) {
    const existing = await tx.scratchpadItem.findFirst({
      where: {
        id: itemId,
        spaceId: actor.spaceId,
        OR: [{ memberUserId: null }, { memberUserId: actor.userId }],
      },
    });
    if (!existing) throw new IsolationError();
    if (existing.memberUserId === null) await assertCanChangeLockedBot(tx, actor, existing.botId);
    return existing;
  }

  /** The actor's own private memory with a private bot, with its index ready to write in. */
  async function listMemberMemory(actor: Actor, botId: string) {
    const bot = await repos.getBot(actor, botId);
    if (!isPrivateBot(bot)) return [];
    const scope = { scope: "member" as const, botId, memberUserId: actor.userId };
    let { documents } = await deps.memory.read(scope, memoryContext(actor, botId));
    if (!documents.some((doc) => doc.path === MEMORY_INDEX_PATH)) {
      await deps.memory
        .commit(
          { ...scope, path: MEMORY_INDEX_PATH, content: "", expectedRevision: 0 },
          memoryContext(actor, botId),
        )
        .catch((error: unknown) => {
          // Another request made it first; read what it wrote.
          if (!(error instanceof MemoryRevisionConflictError)) throw error;
        });
      ({ documents } = await deps.memory.read(scope, memoryContext(actor, botId)));
    }
    return documents.map((doc) => ({
      id: doc.id,
      scope: "member" as const,
      botId,
      path: doc.path,
      content: doc.content,
      revision: doc.revision,
      updatedAt: doc.updatedAt ?? new Date().toISOString(),
    }));
  }

  /**
   * A memory document the actor may change: their own private memory, the Space's shared
   * memory, or a bot's memory, which on a private bot only its creator or a Space owner edits.
   */
  async function editableMemoryDocument(
    actor: Actor,
    documentId: string,
  ): Promise<{ id: string; scope: "bot" | "user" | "member"; botId: string | null; path: string }> {
    const doc = await deps.prisma.memoryDocument.findFirst({
      where: { id: documentId, spaceId: actor.spaceId },
      include: {
        bot: {
          select: { id: true, userId: true, conversationMode: true, access: true, spaceRole: true },
        },
      },
    });
    if (!doc) {
      const member = await deps.prisma.memberMemoryDocument.findFirst({
        where: { id: documentId, spaceId: actor.spaceId, memberUserId: actor.userId },
      });
      if (!member) throw new IsolationError();
      if (!(await canViewBot(deps.prisma, actor, member.botId))) throw new IsolationError();
      return { ...member, scope: "member" };
    }
    if (doc.scope === "bot" && doc.botId) {
      if (!doc.bot) throw new IsolationError();
      await assertCanChangeBot(deps.prisma, actor, doc.bot);
    }
    return { ...doc, scope: doc.scope === "bot" ? "bot" : "user" };
  }

  async function visibleMemoryDocumentWhere(
    actor: Actor,
    botId?: string,
    scope?: string,
  ): Promise<Prisma.MemoryDocumentWhereInput> {
    const spaceOwner = await safeIsSpaceOwner(deps.prisma, actor);
    const botVisibility: Prisma.MemoryDocumentWhereInput = spaceOwner
      ? {}
      : { OR: [{ botId: null }, { bot: visibleBotWhere(actor.userId, false) }] };
    return {
      spaceId: actor.spaceId,
      ...(botId ? { botId } : {}),
      ...(scope ? { scope } : {}),
      AND: [botVisibility],
    };
  }

  return {
    memory: {
      list: authed.memory.list.handler(async ({ context, input }) => {
        if (input.scope === "member") {
          if (!input.botId) throw new ClientError("BAD_REQUEST", "Private memory needs its bot");
          return listMemberMemory(context.actor, input.botId);
        }
        const docs = await deps.prisma.memoryDocument.findMany({
          where: await visibleMemoryDocumentWhere(context.actor, input.botId, input.scope),
        });
        return docs.map((doc) => ({
          id: doc.id,
          scope: doc.scope as "bot" | "user",
          botId: doc.botId,
          path: doc.path,
          content: doc.content,
          revision: doc.revision,
          updatedAt: doc.updatedAt.toISOString(),
        }));
      }),
      budget: authed.memory.budget.handler(async ({ context, input }) => {
        const bot = await repos.getBot(context.actor, input.botId);
        const policy = resolveBotContextPolicy(bot);
        // Read through the store a run uses, so the numbers match what the bot receives.
        const documents = await readAgentMemory(
          deps.memory,
          input.botId,
          {
            operationId: "mem",
            traceId: "mem",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            botId: input.botId,
            signal: context.signal ?? new AbortController().signal,
          },
          latestEndedDate(new Date()),
          isPrivateBot(bot) ? context.actor.userId : undefined,
          {
            includeOwnMemory: policy.allowOwnMemory,
            includeSharedMemory: policy.allowSharedMemory,
          },
        );
        return buildAgentMemoryPrompt(documents).plan;
      }),
      create: authed.memory.create.handler(async ({ context, input }) => {
        const rawPath = input.path.trim().replace(/^\/+/, "");
        const normalized = rawPath.toLowerCase().endsWith(".md") ? rawPath : `${rawPath}.md`;
        if (
          !normalized ||
          normalized.includes("..") ||
          normalized.includes("/") ||
          normalized.includes("\\") ||
          normalized === MEMORY_INDEX_PATH ||
          normalized === MEMORY_ARCHIVE_PATH
        ) {
          throw new ClientError(
            "BAD_REQUEST",
            "Use a simple filename like notes.md (not MEMORY.md or ARCHIVE.md).",
          );
        }
        if (input.scope === "bot") {
          if (!input.botId) throw new ClientError("BAD_REQUEST", "Private memory needs its bot.");
          const bot = await repos.getBot(context.actor, input.botId);
          await assertCanChangeBot(deps.prisma, context.actor, bot);
        }
        const owner =
          input.scope === "bot"
            ? { scope: "bot" as const, botId: input.botId! }
            : { scope: "user" as const };
        const existing = await deps.memory.read(
          { ...owner, path: normalized },
          memoryContext(context.actor, input.botId, context.signal),
        );
        if (existing.documents.length > 0) {
          throw new ClientError(
            "CONFLICT",
            `A memory document named ${normalized} already exists.`,
          );
        }
        const created = await deps.memory.commit(
          {
            ...owner,
            path: normalized,
            content: input.content,
            expectedRevision: 0,
          },
          {
            ...memoryContext(context.actor, input.botId, context.signal),
            manualEdit: true,
          },
        );
        await memoryDocumentChanged(context.actor, input.scope);
        return {
          id: created.id,
          scope: input.scope,
          botId: input.scope === "bot" ? (input.botId ?? null) : null,
          path: created.path,
          content: created.content,
          revision: created.revision,
          updatedAt: new Date().toISOString(),
        };
      }),
      setScope: authed.memory.setScope.handler(async ({ context, input }) => {
        const doc = await editableMemoryDocument(context.actor, input.documentId);
        if (doc.scope === "member") {
          throw new ClientError("BAD_REQUEST", "Member private memory cannot change scope.");
        }
        if (!isDeletableMemoryDocument(doc.path)) {
          throw new ClientError("BAD_REQUEST", `${doc.path} cannot be moved between scopes.`);
        }
        const source = await deps.prisma.memoryDocument.findFirst({
          where: { id: doc.id, spaceId: context.actor.spaceId },
        });
        if (!source) throw new IsolationError();
        if (input.targetScope === "bot") {
          const targetBotId = input.botId ?? source.botId;
          if (!targetBotId) {
            throw new ClientError("BAD_REQUEST", "Choose a bot for private memory.");
          }
          const bot = await repos.getBot(context.actor, targetBotId);
          await assertCanChangeBot(deps.prisma, context.actor, bot);
        }
        const targetBotId = input.targetScope === "bot" ? (input.botId ?? source.botId!) : null;
        if (source.scope === input.targetScope && source.botId === targetBotId) {
          return {
            id: source.id,
            scope: source.scope as "bot" | "user",
            botId: source.botId,
            path: source.path,
            content: source.content,
            revision: source.revision,
            updatedAt: source.updatedAt.toISOString(),
          };
        }
        const targetOwner =
          input.targetScope === "bot"
            ? { scope: "bot" as const, botId: targetBotId! }
            : { scope: "user" as const };
        const memCtx = {
          ...memoryContext(context.actor, targetBotId ?? undefined, context.signal),
          manualEdit: true,
        };
        const existingAtTarget = await deps.memory.read(
          { ...targetOwner, path: source.path },
          memCtx,
        );
        if (existingAtTarget.documents.length > 0) {
          throw new ClientError(
            "CONFLICT",
            `A document named ${source.path} already exists in ${input.targetScope === "user" ? "Shared Space memory" : "this bot's private memory"}.`,
          );
        }
        const created = await deps.memory.commit(
          {
            ...targetOwner,
            path: source.path,
            content: source.content,
            expectedRevision: 0,
          },
          memCtx,
        );
        await deps.memory.remove(
          {
            id: source.id,
            scope: doc.scope,
            botId: source.botId ?? undefined,
            path: source.path,
          },
          memCtx,
        );
        await Promise.all([
          memoryDocumentChanged(context.actor, "bot"),
          memoryDocumentChanged(context.actor, "user"),
        ]);
        return {
          id: created.id,
          scope: input.targetScope,
          botId: targetBotId,
          path: created.path,
          content: created.content,
          revision: created.revision,
          updatedAt: new Date().toISOString(),
        };
      }),
      update: authed.memory.update.handler(async ({ context, input }) => {
        const doc = await editableMemoryDocument(context.actor, input.documentId);
        const updated = await deps.memory
          .commit(
            {
              scope: doc.scope,
              botId: doc.botId ?? undefined,
              ...(doc.scope === "member" ? { memberUserId: context.actor.userId } : {}),
              path: doc.path,
              content: input.content,
              expectedRevision: input.expectedRevision,
            },
            {
              ...memoryContext(context.actor, undefined, context.signal),
              manualEdit: true,
            },
          )
          .catch((error: unknown) => {
            if (error instanceof MemoryRevisionConflictError) {
              throw new ClientError("CONFLICT", error.message);
            }
            throw error;
          });
        await memoryDocumentChanged(context.actor, doc.scope);
        return {
          id: updated.id,
          scope: doc.scope,
          botId: doc.botId,
          path: updated.path,
          content: updated.content,
          revision: updated.revision,
          updatedAt: new Date().toISOString(),
        };
      }),
      remove: authed.memory.remove.handler(async ({ context, input }) => {
        const doc = await editableMemoryDocument(context.actor, input.documentId);
        if (!isDeletableMemoryDocument(doc.path)) {
          throw new ORPCError("BAD_REQUEST", {
            message: `${doc.path} cannot be deleted; edit its content instead.`,
          });
        }
        await deps.memory.remove(
          {
            id: doc.id,
            scope: doc.scope,
            botId: doc.botId ?? undefined,
            ...(doc.scope === "member" ? { memberUserId: context.actor.userId } : {}),
            path: doc.path,
          },
          {
            ...memoryContext(context.actor, undefined, context.signal),
            manualEdit: true,
          },
        );
        await memoryDocumentChanged(context.actor, doc.scope);
        return { ok: true as const };
      }),
      suggestions: authed.memory.suggestions.handler(async ({ context, input }) => {
        if (input.botId) await repos.getBot(context.actor, input.botId);
        const { canReview, suggestions } = await listMemorySuggestions(
          deps.prisma,
          context.actor,
          input.botId,
        );
        return {
          canReview,
          suggestions: suggestions.map((suggestion) => ({
            id: suggestion.id,
            botId: suggestion.botId,
            kind: (suggestion.kind === "skill" ? "skill" : "memory") as "memory" | "skill",
            title: suggestion.title,
            description: suggestion.description,
            targetScope: (suggestion.targetScope === "user" ? "user" : "bot") as "bot" | "user",
            content: suggestion.content,
            mine: suggestion.proposerUserId === context.actor.userId,
            createdAt: suggestion.createdAt.toISOString(),
          })),
        };
      }),
      reviewSuggestion: authed.memory.reviewSuggestion.handler(async ({ context, input }) => {
        await reviewMemorySuggestion(
          { prisma: deps.prisma, memory: deps.memory },
          context.actor,
          input,
          context.signal,
        );
        await deps.events.publishSpaceChange?.(context.actor.spaceId, "memory");
        return { ok: true as const };
      }),
      exportMarkdown: authed.memory.exportMarkdown.handler(async ({ context, input }) => {
        const docs = await deps.prisma.memoryDocument.findMany({
          where: await visibleMemoryDocumentWhere(context.actor, input.botId),
        });
        return docs.map((d) => `# ${d.path}\n\n${d.content}`).join("\n\n");
      }),
      providerConfig: authed.memory.providerConfig.handler(({ context, input }) =>
        readMemoryProviderConfig(deps, context.actor, input?.scope),
      ),
      providers: authed.memory.providers.handler(() => memoryProviderDescriptors()),
      connectProvider: authed.memory.connectProvider.handler(async ({ context, input }) => {
        const result = await persistMemoryProviderConfig(deps, context.actor, input);
        await memoryChanged(context.actor, input?.scope);
        return result;
      }),
      updateProvider: authed.memory.updateProvider.handler(async ({ context, input }) => {
        const result = await updateMemoryProviderConfig(deps, context.actor, input);
        await memoryChanged(context.actor, input?.scope);
        return result;
      }),
      setDefaultScope: authed.memory.setDefaultScope.handler(async ({ context, input }) => {
        const result = await updateMemoryProviderDefaultScope(deps, context.actor, input);
        await memoryChanged(context.actor, input?.scope);
        return result;
      }),
      disconnectProvider: authed.memory.disconnectProvider.handler(async ({ context, input }) => {
        const result = await disconnectMemoryProvider(
          deps,
          context.actor,
          input?.scope,
          input?.expectedConnection,
        );
        await memoryChanged(context.actor, input?.scope);
        return result;
      }),
    },
    scratchpad: {
      list: authed.scratchpad.list.handler(async ({ context, input }) => {
        const bot = await repos.getBot(context.actor, input.botId);
        return listScratchpadItems(
          { prisma: deps.prisma },
          {
            spaceId: context.actor.spaceId,
            botId: input.botId,
            memberUserId: isPrivateBot(bot) ? context.actor.userId : null,
            status: input.status,
            includeDone: input.includeDone ?? false,
          },
        );
      }),
      create: authed.scratchpad.create.handler(async ({ context, input }) => {
        const before = await repos.getBot(context.actor, input.botId);
        const row = await deps.prisma.$transaction(async (tx) => {
          const bot = await lockBotForSettings(tx, context.actor, input.botId);
          const drafted = input.conversationMode ?? conversationModeOf(before);
          if (drafted !== conversationModeOf(bot)) throw new ChatMovedError();
          return tx.scratchpadItem.create({
            data: {
              spaceId: context.actor.spaceId,
              botId: input.botId,
              userId: context.actor.userId,
              memberUserId: isPrivateBot(bot) ? context.actor.userId : null,
              title: input.title.trim(),
              status: input.status,
              notes: input.notes.trim(),
            },
          });
        });
        return mapScratchpadItem(row);
      }),
      update: authed.scratchpad.update.handler(async ({ context, input }) => {
        if (input.status !== undefined && !isScratchpadStatus(input.status)) {
          throw new ORPCError("BAD_REQUEST", { message: "Invalid scratchpad status." });
        }
        const row = await deps.prisma.$transaction(async (tx) => {
          const existing = await editableScratchpadItem(tx, context.actor, input.itemId);
          return tx.scratchpadItem.update({
            where: { id: existing.id },
            data: {
              ...(input.title !== undefined ? { title: input.title.trim() } : {}),
              ...(input.status !== undefined && input.status !== existing.status
                ? {
                    status: input.status,
                    userCompletedAt: input.status === "done" ? new Date() : null,
                  }
                : {}),
              ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
            },
          });
        });
        return mapScratchpadItem(row);
      }),
      remove: authed.scratchpad.remove.handler(async ({ context, input }) => {
        await deps.prisma.$transaction(async (tx) => {
          const existing = await editableScratchpadItem(tx, context.actor, input.itemId);
          await tx.scratchpadItem.delete({ where: { id: existing.id } });
        });
        return { ok: true as const };
      }),
    },
    skills: {
      list: authed.skills.list.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        return taughtSkills.list(context.actor, input.botId);
      }),
      get: authed.skills.get.handler(async ({ context, input }) =>
        taughtSkills.get(context.actor, input.skillId),
      ),
      start: authed.skills.start.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        return taughtSkills.start(context.actor, input.botId, input.goal);
      }),
      appendEvent: authed.skills.appendEvent.handler(async ({ context, input }) =>
        taughtSkills.appendEvent(context.actor, input.skillId, input.event),
      ),
      snapshot: authed.skills.snapshot.handler(async ({ context, input }) =>
        taughtSkills.snapshot(context.actor, input.skillId),
      ),
      stop: authed.skills.stop.handler(async ({ context, input }) =>
        taughtSkills.stop(context.actor, input.skillId),
      ),
      updateDraft: authed.skills.updateDraft.handler(async ({ context, input }) =>
        taughtSkills.updateDraft(context.actor, input.skillId, {
          name: input.name,
          playbook: input.playbook,
        }),
      ),
      save: authed.skills.save.handler(async ({ context, input }) =>
        taughtSkills.save(context.actor, input.skillId, input.name),
      ),
      testRun: authed.skills.testRun.handler(async ({ context, input }) =>
        taughtSkills.testRun(context.actor, input.skillId, input.prompt),
      ),
      remove: authed.skills.remove.handler(async ({ context, input }) =>
        taughtSkills.remove(context.actor, input.skillId),
      ),
    },
    agentSkills: {
      list: authed.agentSkills.list.handler(async ({ context }) => agentSkills.list(context.actor)),
      get: authed.agentSkills.get.handler(async ({ context, input }) =>
        agentSkills.get(context.actor, input),
      ),
      create: authed.agentSkills.create.handler(async ({ context, input }) =>
        agentSkills.create(context.actor, input),
      ),
      update: authed.agentSkills.update.handler(async ({ context, input }) =>
        agentSkills.update(context.actor, input),
      ),
      remove: authed.agentSkills.remove.handler(async ({ context, input }) =>
        agentSkills.remove(context.actor, input.skillId),
      ),
    },
  };
}
