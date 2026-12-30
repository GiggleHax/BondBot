import { planLimitsReader, readMemberPlanLimits, readSpendRules } from "@rakazo/adapters";
import type { Actor, UsageBreakdownInput, UsageRecord } from "@rakazo/contracts";
import {
  ACCOUNT_EXPORT_PAGE_PATH,
  ACCOUNT_IMPORT_PAGE_PATH,
  attachmentMaxBytes,
  attachmentMaxCount,
} from "@rakazo/contracts";
import { AttachmentValidationError, ClientError } from "@rakazo/core";
import {
  IsolationError,
  knownFigures,
  LISTED_ARTIFACT,
  MEDIA_OPERATION_KINDS,
  memberVisibleWhere,
  readUsageBreakdown,
} from "@rakazo/db";
import { requireIdentityConfirmation } from "../auth/identity-confirmation.js";
import { exportBotManifest } from "../bots/bot-export.js";
import { markUpArtifact } from "../content/artifact-markup.js";
import {
  createOwnedArtifact,
  deleteArtifactFamily,
  getOwnedArtifact,
  getSpaceArtifact,
  getSpaceArtifactById,
  listArtifactVersions,
  listSpaceArtifacts,
} from "../content/artifacts.js";
import { querySpaceSearch } from "../content/search.js";
import { assertShownThread } from "../threads/chat-moved.js";
import { listSpaceRuns } from "../threads/runs.js";
import { readSessionUsage } from "../usage/session-usage.js";
import type { RouterContext } from "./context.js";

export function contentRoutes(ctx: RouterContext) {
  const { deps, repos, favicons, groupRepos, authed, refreshExpiredCredential } = ctx;
  const readSpend = async (actor: Actor, input: UsageBreakdownInput) =>
    readUsageBreakdown(deps.prisma, actor, input, {
      rules: await readSpendRules(
        {
          prisma: deps.prisma,
          secrets: deps.secrets,
          modelConnectionFetch: deps.modelConnectionFetch,
          allowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint,
        },
        actor,
      ),
    });
  return {
    artifacts: {
      list: authed.artifacts.list.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        const rows = await deps.prisma.artifact.findMany({
          where: {
            botId: input.botId,
            groupId: null,
            spaceId: context.actor.spaceId,
            AND: [memberVisibleWhere(context.actor.userId)],
            ...LISTED_ARTIFACT,
          },
        });
        return rows.map((row) => ({
          id: row.id,
          botId: row.botId,
          groupId: row.groupId,
          runId: row.runId,
          name: row.name,
          description: row.description,
          mimeType: row.mimeType,
          size: row.size,
          version: row.version,
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      listSpace: authed.artifacts.listSpace.handler(async ({ context, input }) => {
        if (input.botId) await repos.getBot(context.actor, input.botId);
        return listSpaceArtifacts(deps, context.actor, input);
      }),
      listVersions: authed.artifacts.listVersions.handler(async ({ context, input }) => {
        return listArtifactVersions(deps, context.actor, input);
      }),
      create: authed.artifacts.create.handler(async ({ context, input }) => {
        const target = input.botId
          ? await repos.getBot(context.actor, input.botId)
          : await groupRepos.getGroupTarget(context.actor, input.groupId!);
        const botId = "members" in target ? target.members[0]?.bot.id : target.id;
        if (!botId) throw new IsolationError();
        assertShownThread({ threadId: target.thread?.id ?? "" }, input.expectedThreadId);
        try {
          return await createOwnedArtifact(
            { ...deps, maxUploadSizeBytes: attachmentMaxBytes(deps.env) },
            context.actor,
            { ...input, botId },
          );
        } catch (error) {
          if (error instanceof AttachmentValidationError) {
            throw new ClientError("BAD_REQUEST", error.message);
          }
          throw error;
        }
      }),
      get: authed.artifacts.get.handler(async ({ context, input }) => {
        if (input.groupId) {
          const group = await groupRepos.getGroupTarget(context.actor, input.groupId);
          const contextBotId = group.members[0]?.bot.id;
          if (!contextBotId) throw new IsolationError();
          return getSpaceArtifact(deps, context.actor, {
            artifactId: input.artifactId,
            groupId: input.groupId,
            contextBotId,
          });
        }
        await repos.getBot(context.actor, input.botId!);
        try {
          return await getOwnedArtifact(deps, context.actor, {
            botId: input.botId!,
            artifactId: input.artifactId,
          });
        } catch (error) {
          if (error instanceof IsolationError) throw error;
          throw error;
        }
      }),
      markUp: authed.artifacts.markUp.handler(async ({ context, input }) => {
        const target = input.botId
          ? await repos.getBot(context.actor, input.botId)
          : await groupRepos.getGroupTarget(context.actor, input.groupId!);
        const botId = "members" in target ? target.members[0]?.bot.id : target.id;
        if (!botId) throw new IsolationError();
        assertShownThread({ threadId: target.thread?.id ?? "" }, input.expectedThreadId);
        return markUpArtifact(
          {
            ...deps,
            maxUploadSizeBytes: attachmentMaxBytes(deps.env),
            maxAttachmentsPerMessage: attachmentMaxCount(deps.env),
          },
          context.actor,
          { ...input, botId },
          context.signal,
        );
      }),
      getById: authed.artifacts.getById.handler(async ({ context, input }) => {
        return getSpaceArtifactById(deps, context.actor, input);
      }),
      remove: authed.artifacts.remove.handler(async ({ context, input }) => {
        return deleteArtifactFamily(deps, context.actor, { familyId: input.artifactId });
      }),
      removeMany: authed.artifacts.removeMany.handler(async ({ context, input }) => {
        const readOnlyIds: string[] = [];
        for (const familyId of new Set(input.artifactIds)) {
          try {
            await deleteArtifactFamily(deps, context.actor, { familyId });
          } catch (error) {
            // Missing and inaccessible files must be indistinguishable.
            if (error instanceof IsolationError) continue;
            if (error instanceof ClientError && error.kind === "FORBIDDEN") {
              readOnlyIds.push(familyId);
              continue;
            }
            // Earlier files may already be gone and the success middleware will not run.
            void deps.events?.publishSpaceChange?.(context.actor.spaceId, "artifacts");
            throw error;
          }
        }
        return { readOnlyIds };
      }),
    },
    usage: {
      list: authed.usage.list.handler(async ({ context }) => {
        const rows = await deps.prisma.usageRecord.findMany({
          where: {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            fundingSource: "customer",
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        });
        return rows.map((row) => ({
          id: row.id,
          botId: row.botId,
          runId: row.runId,
          provider: row.provider,
          model: row.model,
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          cacheReadTokens: row.cacheReadTokens,
          cacheWriteTokens: row.cacheWriteTokens,
          cacheWrite1hTokens: row.cacheWrite1hTokens,
          reasoningTokens: row.reasoningTokens,
          totalTokens: row.totalTokens,
          costUsd: row.costUsd,
          costSource: row.costSource,
          pricingVersion: row.pricingVersion,
          usageSource: row.usageSource,
          callId: row.callId,
          operationId: row.operationId,
          operationKind: row.operationKind as UsageRecord["operationKind"],
          parentRunId: row.parentRunId,
          agentId: row.agentId,
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      limits: authed.usage.limits.handler(({ context, input }) =>
        readMemberPlanLimits(
          deps.prisma,
          deps.secrets,
          context.actor.userId,
          deps.planLimits ?? planLimitsReader,
          (secretId, provider) => refreshExpiredCredential(context.actor, secretId, provider),
          input
            ? {
                refresh: input.refresh,
                credentialId: input.credentialId,
                includeUnavailable: input.includeUnavailable,
              }
            : undefined,
        ),
      ),
      summary: authed.usage.summary.handler(async ({ context }) => {
        const where = {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          fundingSource: "customer",
        };
        const sums = {
          inputTokens: true,
          outputTokens: true,
          totalTokens: true,
        } as const;
        const counts = { _all: true, ...sums } as const;
        // Money comes from the breakdown, so this and Settings cannot disagree about a cost.
        const [spend, result, modelGroups, runGroups, mediaGroups] = await Promise.all([
          readSpend(context.actor, { range: "all", spaceId: context.actor.spaceId }),
          deps.prisma.usageRecord.aggregate({ where, _sum: sums, _count: counts }),
          deps.prisma.usageRecord.groupBy({
            by: ["provider", "model"],
            where,
            _sum: sums,
            _count: counts,
          }),
          deps.prisma.usageRecord.groupBy({ by: ["runId", "parentRunId"], where }),
          deps.prisma.usageRecord.groupBy({
            by: ["provider", "model"],
            where: { ...where, operationKind: { in: MEDIA_OPERATION_KINDS } },
            _count: { _all: true },
          }),
        ]);
        // Media counts no tokens.
        const mediaCalls = (group?: { provider: string; model: string }) =>
          mediaGroups
            .filter(
              (row) => !group || (row.provider === group.provider && row.model === group.model),
            )
            .reduce((total, row) => total + row._count._all, 0);
        const runs = new Set(runGroups.map((row) => row.parentRunId ?? row.runId).filter(Boolean))
          .size;
        const knownSums = (
          group: {
            _sum: Record<keyof typeof sums, number | null>;
            _count: Record<keyof typeof counts, number>;
          },
          media: number,
          row?: { costUsd?: number | null; includedCalls?: number; partial?: readonly string[] },
        ) => {
          // A measured field with nothing in it is a group of media only, which has no such figure.
          const figure = (field: keyof typeof sums) => ({
            sum: group._sum[field],
            complete: group._count[field] + media === group._count._all,
          });
          const tokenFigures = knownFigures(
            {
              inputTokens: figure("inputTokens"),
              outputTokens: figure("outputTokens"),
              totalTokens: figure("totalTokens"),
            },
            group._count._all ? null : 0,
          );
          const partial = [
            ...(tokenFigures.partial ?? []),
            ...(row?.partial?.includes("costUsd") ? (["costUsd"] as const) : []),
          ];
          return {
            ...tokenFigures,
            costUsd: row ? (row.costUsd ?? null) : 0,
            ...(row?.includedCalls && { includedCalls: row.includedCalls }),
            ...(partial.length > 0 ? { partial } : {}),
            modelCalls: group._count._all,
          };
        };
        return {
          ...knownSums(result, mediaCalls(), spend.totals),
          runs,
          models: modelGroups
            .map((group) => ({
              provider: group.provider,
              model: group.model,
              ...knownSums(
                group,
                mediaCalls(group),
                spend.models.find(
                  (row) => row.provider === group.provider && row.model === group.model,
                ),
              ),
            }))
            .sort(
              (a, b) => (b.totalTokens ?? 0) - (a.totalTokens ?? 0) || b.modelCalls - a.modelCalls,
            ),
        };
      }),
      breakdown: authed.usage.breakdown.handler(({ context, input }) =>
        readSpend(context.actor, input),
      ),
      session: authed.usage.session.handler(({ context, input }) =>
        readSessionUsage(deps, context.actor, input),
      ),
    },
    export: {
      bot: authed.export.bot.handler(async ({ context, input }) =>
        exportBotManifest(deps, context.actor, await repos.getBot(context.actor, input.botId), {
          signal: context.signal,
        }),
      ),
      accountPage: authed.export.accountPage.handler(() => ({
        url: new URL(ACCOUNT_EXPORT_PAGE_PATH, deps.env.webOrigin).href,
        importUrl: new URL(ACCOUNT_IMPORT_PAGE_PATH, deps.env.webOrigin).href,
      })),
      accountToken: authed.export.accountToken.handler(async ({ context }) => {
        await requireIdentityConfirmation(deps.auth, context);
        return { token: await deps.auth.issueAccountExportToken(context.actor.userId) };
      }),
    },
    search: {
      query: authed.search.query.handler(async ({ context, input }) => ({
        hits: await querySpaceSearch(deps.prisma, context.actor, input.q, context.signal),
      })),
    },
    links: {
      favicon: authed.links.favicon.handler(async ({ input }) => favicons.favicon(input.origin)),
    },
    runs: {
      list: authed.runs.list.handler(async ({ context, input }) => ({
        runs: await listSpaceRuns(
          deps.prisma,
          context.actor,
          input.filter,
          input.status,
          input.chats,
        ),
      })),
    },
  };
}
