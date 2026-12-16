import type { ListedModelPricing, ModelCredential, SpendDeps } from "@rakazo/adapters";
import {
  catalogModelLabel,
  catalogModelPricing,
  compatibleEndpointPreset,
  connectionModelSettings,
  endpointMetadata,
  findConnectedModelCredential,
  listPiCatalog,
  modelProviderDefinition,
  readEndpointPricing,
  readModelSecret,
  readSubscriptionSignIns,
} from "@rakazo/adapters";
import type {
  Actor,
  SessionUsage,
  SessionUsageInput,
  SessionUsageModel,
  SessionUsagePricing,
} from "@rakazo/contracts";
import {
  canonicalPiProviderId,
  DEFAULT_MODEL_CONTEXT_WINDOW,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "@rakazo/contracts";
import { conversationRunsWhere, MEDIA_OPERATION_KINDS } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { modelSetup } from "../routes/shared.js";
import { resolveThreadTarget } from "../threads/thread-target.js";

const MEDIA_KINDS = new Set<string>(MEDIA_OPERATION_KINDS);

function toSessionPricing(pricing: ListedModelPricing | undefined): SessionUsagePricing | null {
  if (!pricing) return null;
  return {
    inputPerMillion: pricing.input,
    outputPerMillion: pricing.output,
    cacheReadPerMillion: pricing.cacheRead,
    cacheWritePerMillion: pricing.cacheWrite,
  };
}

function snapshotRates(value: unknown): ListedModelPricing | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const num = (candidate: unknown) =>
    typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0
      ? candidate
      : undefined;
  const input = num(raw.input);
  const output = num(raw.output);
  const cacheRead = num(raw.cacheRead) ?? 0;
  const cacheWrite = num(raw.cacheWrite) ?? 0;
  if (input === undefined || output === undefined) return undefined;
  if (input === 0 && output === 0 && cacheRead === 0 && cacheWrite === 0) return undefined;
  return { input, output, cacheRead, cacheWrite };
}

function compatibleEndpointName(baseUrl: string, fallbackLabel?: string): string {
  const preset = compatibleEndpointPreset(baseUrl);
  if (preset) return preset.name;
  if (fallbackLabel?.trim()) return fallbackLabel.trim();
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return "OpenAI-compatible";
  }
}

// listPiCatalog returns a stable array until the provider allowlist changes.
function indexCatalog(catalog: ReturnType<typeof listPiCatalog>) {
  const providerNames = new Map<string, string>();
  const modelEntries = new Map<string, (typeof catalog)[number]>();
  const idsByProvider = new Map<string, string[]>();
  for (const entry of catalog) {
    const provider = canonicalPiProviderId(entry.provider);
    if (!providerNames.has(provider)) providerNames.set(provider, entry.providerName);
    const key = `${provider}:${entry.id}`;
    if (!modelEntries.has(key)) modelEntries.set(key, entry);
    const ids = idsByProvider.get(provider) ?? [];
    ids.push(entry.id);
    idsByProvider.set(provider, ids);
  }
  return { providerNames, modelEntries, idsByProvider };
}

const catalogIndexes = new WeakMap<
  ReturnType<typeof listPiCatalog>,
  ReturnType<typeof indexCatalog>
>();

function sessionCatalog() {
  const catalog = listPiCatalog();
  const cached = catalogIndexes.get(catalog);
  if (cached) return cached;
  const index = indexCatalog(catalog);
  catalogIndexes.set(catalog, index);
  return index;
}

type ActiveModelMeta = {
  provider: string | null;
  providerName: string | null;
  modelId: string | null;
  modelLabel: string | null;
  contextWindow: number | null;
  pricing: ListedModelPricing | undefined;
};

function spendDeps(deps: RouterDeps): SpendDeps {
  return {
    prisma: deps.prisma,
    secrets: deps.secrets,
    modelConnectionFetch: deps.modelConnectionFetch,
    allowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint,
  };
}

async function resolveActiveBotModelMeta(
  deps: RouterDeps,
  actor: Actor,
  bot: {
    modelProvider: string | null;
    modelId: string | null;
    modelCredentialId: string | null;
  },
): Promise<ActiveModelMeta> {
  let provider: string | null = bot.modelProvider ? canonicalPiProviderId(bot.modelProvider) : null;
  let modelId: string | null = bot.modelId ?? null;
  let credential: ModelCredential = null;

  if (provider && modelId) {
    credential = await findConnectedModelCredential(
      deps.prisma,
      deps.secrets,
      actor,
      provider,
      modelId,
      { preferredCredentialId: bot.modelCredentialId },
    );
  } else {
    const setup = await modelSetup(deps, actor);
    provider = setup.model?.provider ? canonicalPiProviderId(setup.model.provider) : null;
    modelId = setup.model?.modelId ?? null;
    credential = setup.main?.credential ?? null;
  }

  if (!provider || !modelId) {
    return {
      provider,
      providerName: null,
      modelId,
      modelLabel: null,
      contextWindow: null,
      pricing: undefined,
    };
  }

  const { modelEntries, idsByProvider } = sessionCatalog();
  const catalogEntry = modelEntries.get(`${provider}:${modelId}`);
  const providerModels = idsByProvider.get(provider);

  let providerName =
    catalogEntry?.providerName ?? modelProviderDefinition(provider)?.displayName ?? provider;
  let modelLabel = catalogEntry?.label ?? catalogModelLabel(modelId, undefined, providerModels);
  let contextWindow: number | null = catalogEntry?.contextWindow ?? null;
  let pricing = catalogModelPricing(provider, modelId);

  if (credential) {
    // An unreadable or malformed secret keeps catalog metadata only.
    const secret = await readModelSecret(spendDeps(deps), actor.userId, credential.secretId);
    if (secret?.kind === "openai_compatible") {
      providerName = compatibleEndpointName(secret.baseUrl, credential.label);
      modelLabel = modelId;
      const settings = connectionModelSettings(secret, provider, modelId, credential);
      const meta = await endpointMetadata(spendDeps(deps), secret, modelId);
      contextWindow =
        settings.contextWindow ?? meta?.details?.contextWindow ?? DEFAULT_MODEL_CONTEXT_WINDOW;
      pricing = meta?.pricing ?? pricing;
    } else if (secret && secret.kind !== "oauth" && secret.contextWindow !== undefined) {
      contextWindow = secret.contextWindow;
    }
  } else if (provider === OPENAI_COMPATIBLE_PROVIDER_ID) {
    providerName = "OpenAI-compatible";
    contextWindow ??= DEFAULT_MODEL_CONTEXT_WINDOW;
  }

  return {
    provider,
    providerName,
    modelId,
    modelLabel,
    contextWindow,
    pricing,
  };
}

export async function readSessionUsage(
  deps: RouterDeps,
  actor: Actor,
  input: SessionUsageInput,
): Promise<SessionUsage> {
  const target = await resolveThreadTarget(
    deps.prisma,
    actor,
    { botId: input.botId },
    { includeArchived: true },
  );
  if (target.kind !== "bot") {
    throw new Error("Session usage is only available for bot chats");
  }

  const [thread, lastCleared, userMessages, assistantMessages, lastMessage, activeModel] =
    await Promise.all([
      deps.prisma.thread.findUniqueOrThrow({
        where: { id: target.threadId },
        select: { createdAt: true },
      }),
      deps.prisma.event.findFirst({
        where: { threadId: target.threadId, type: "thread.cleared" },
        orderBy: { seq: "desc" },
        select: { createdAt: true },
      }),
      deps.prisma.message.count({ where: { threadId: target.threadId, role: "user" } }),
      deps.prisma.message.count({ where: { threadId: target.threadId, role: "bot" } }),
      deps.prisma.message.findFirst({
        where: { threadId: target.threadId },
        orderBy: { seq: "desc" },
        select: { createdAt: true },
      }),
      resolveActiveBotModelMeta(deps, actor, target.bot),
    ]);

  const sessionStartedAt = lastCleared?.createdAt ?? thread.createdAt;
  // Usage keeps a run id and no relation to the run, so the conversation's runs are read first.
  const sessionRuns = await deps.prisma.run.findMany({
    where: {
      spaceId: actor.spaceId,
      ...conversationRunsWhere(target.threadId),
      ...(lastCleared ? { createdAt: { gte: sessionStartedAt } } : {}),
    },
    select: { id: true },
  });

  const records = await deps.prisma.usageRecord.findMany({
    where: {
      spaceId: actor.spaceId,
      fundingSource: "customer",
      createdAt: { gte: sessionStartedAt },
      OR: [
        { runId: { in: sessionRuns.map((run) => run.id) } },
        { operationId: { startsWith: `compact:${target.threadId}:` } },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      provider: true,
      model: true,
      inputTokens: true,
      outputTokens: true,
      cacheReadTokens: true,
      cacheWriteTokens: true,
      cacheWrite1hTokens: true,
      reasoningTokens: true,
      totalTokens: true,
      costUsd: true,
      costSource: true,
      pricingSnapshot: true,
      billing: true,
      operationKind: true,
      createdAt: true,
    },
  });

  const { providerNames, modelEntries } = sessionCatalog();

  const unpricedEndpointModels = new Set<string>();
  const untaggedProviders = new Set<string>();
  for (const row of records) {
    const provider = canonicalPiProviderId(row.provider);
    if (row.billing == null) untaggedProviders.add(provider);
    if (
      provider === OPENAI_COMPATIBLE_PROVIDER_ID &&
      row.costUsd == null &&
      !snapshotRates(row.pricingSnapshot) &&
      !catalogModelPricing(provider, row.model) &&
      !(activeModel.provider === provider && activeModel.modelId === row.model)
    ) {
      unpricedEndpointModels.add(row.model);
    }
  }
  const [endpointPricing, signIns] = await Promise.all([
    readEndpointPricing(
      spendDeps(deps),
      actor,
      target.bot.modelCredentialId,
      unpricedEndpointModels,
    ),
    readSubscriptionSignIns(spendDeps(deps), actor.userId, untaggedProviders),
  ]);

  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let totalTokens = 0;
  let tokensPartial = false;

  let totalCostUsd = 0;
  let pricedCalls = 0;
  let unpricedCalls = 0;
  let costEstimated = false;
  let includedCalls = 0;
  let includedCostUsd = 0;
  let inputCostSum = 0;
  let outputCostSum = 0;
  let cacheReadCostSum = 0;
  let cacheWriteCostSum = 0;
  let componentsPartial = false;

  let lastContextTokens = 0;
  let lastUsageAt: Date | null = null;

  type ModelAgg = {
    provider: string;
    providerName: string | null;
    model: string;
    modelLabel: string | null;
    modelCalls: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    costUsd: number;
    pricedCalls: number;
    includedCalls: number;
  };
  const byModel = new Map<string, ModelAgg>();

  for (const row of records) {
    lastUsageAt = row.createdAt;
    const canonicalProvider = canonicalPiProviderId(row.provider);
    const isMedia = MEDIA_KINDS.has(row.operationKind);
    const inTok = row.inputTokens ?? 0;
    const outTok = row.outputTokens ?? 0;
    const crTok = row.cacheReadTokens ?? 0;
    const cwTok = (row.cacheWriteTokens ?? 0) + (row.cacheWrite1hTokens ?? 0);
    const reasTok = row.reasoningTokens ?? 0;
    const rowTotal =
      row.totalTokens ??
      (row.inputTokens != null && row.outputTokens != null ? inTok + outTok + crTok + cwTok : null);

    if (!isMedia && (row.inputTokens == null || row.outputTokens == null || rowTotal == null)) {
      tokensPartial = true;
    }

    inputTokens += inTok;
    outputTokens += outTok;
    reasoningTokens += reasTok;
    cacheReadTokens += crTok;
    cacheWriteTokens += cwTok;
    totalTokens += rowTotal ?? inTok + outTok + crTok + cwTok;

    if (
      !isMedia &&
      (row.operationKind === null || row.operationKind === "answer") &&
      (row.inputTokens != null || row.totalTokens != null)
    ) {
      lastContextTokens = rowTotal ?? inTok + outTok + crTok + cwTok;
    }

    const matchesActiveModel =
      canonicalProvider === activeModel.provider && row.model === activeModel.modelId;
    const rates =
      snapshotRates(row.pricingSnapshot) ??
      catalogModelPricing(canonicalProvider, row.model) ??
      (canonicalProvider === OPENAI_COMPATIBLE_PROVIDER_ID
        ? endpointPricing.get(row.model)
        : undefined) ??
      (matchesActiveModel ? activeModel.pricing : undefined);

    const rateInCost = rates ? (inTok * rates.input) / 1_000_000 : 0;
    const rateOutCost = rates ? (outTok * rates.output) / 1_000_000 : 0;
    const rateCrCost = rates ? (crTok * rates.cacheRead) / 1_000_000 : 0;
    const rateCwCost = rates ? (cwTok * rates.cacheWrite) / 1_000_000 : 0;
    const rateSum = rateInCost + rateOutCost + rateCrCost + rateCwCost;

    const signedInSince = signIns.get(canonicalProvider);
    const included =
      row.billing === "subscription" ||
      (row.billing == null && signedInSince !== undefined && row.createdAt >= signedInSince);

    let callCost: number | null = null;
    if (included) {
      includedCalls += 1;
      includedCostUsd +=
        row.costUsd ?? (row.inputTokens != null && row.outputTokens != null ? rateSum : 0);
    } else if (
      (row.costUsd == null || row.costUsd === 0) &&
      (row.costSource === "free-endpoint" || canonicalProvider === "local")
    ) {
      callCost = 0;
      pricedCalls += 1;
    } else if (row.costUsd != null) {
      if (row.costSource?.endsWith("-estimate")) costEstimated = true;
      callCost = row.costUsd;
      totalCostUsd += row.costUsd;
      pricedCalls += 1;
      if (
        rates &&
        (row.costSource !== "provider-reported" ||
          Math.abs(rateSum - row.costUsd) <= Math.max(1e-5, row.costUsd * 0.15))
      ) {
        inputCostSum += rateInCost;
        outputCostSum += rateOutCost;
        cacheReadCostSum += rateCrCost;
        cacheWriteCostSum += rateCwCost;
      } else {
        componentsPartial = true;
      }
    } else if (rates && row.inputTokens != null && row.outputTokens != null) {
      callCost = rateSum;
      totalCostUsd += rateSum;
      pricedCalls += 1;
      costEstimated = true;
      inputCostSum += rateInCost;
      outputCostSum += rateOutCost;
      cacheReadCostSum += rateCrCost;
      cacheWriteCostSum += rateCwCost;
    } else {
      unpricedCalls += 1;
      componentsPartial = true;
    }

    const modelKey = `${canonicalProvider}:${row.model}`;
    const catalogMeta = modelEntries.get(modelKey);
    const agg = byModel.get(modelKey) ?? {
      provider: canonicalProvider,
      providerName: matchesActiveModel
        ? activeModel.providerName
        : (catalogMeta?.providerName ??
          modelProviderDefinition(canonicalProvider)?.displayName ??
          providerNames.get(canonicalProvider) ??
          canonicalProvider),
      model: row.model,
      modelLabel: matchesActiveModel
        ? activeModel.modelLabel
        : (catalogMeta?.label ?? catalogModelLabel(row.model)),
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      pricedCalls: 0,
      includedCalls: 0,
    };
    agg.modelCalls += 1;
    if (included) agg.includedCalls += 1;
    agg.inputTokens += inTok;
    agg.outputTokens += outTok;
    agg.cacheReadTokens += crTok;
    agg.cacheWriteTokens += cwTok;
    agg.reasoningTokens += reasTok;
    agg.totalTokens += rowTotal ?? inTok + outTok + crTok + cwTok;
    if (callCost !== null) {
      agg.costUsd += callCost;
      agg.pricedCalls += 1;
    }
    byModel.set(modelKey, agg);
  }

  const lastMessageAt = lastMessage?.createdAt ?? null;
  const lastActivityDate =
    lastMessageAt && lastUsageAt
      ? lastMessageAt > lastUsageAt
        ? lastMessageAt
        : lastUsageAt
      : (lastMessageAt ?? lastUsageAt);

  const modelCalls = records.length;
  const paidCalls = modelCalls - includedCalls;
  const costUsd = paidCalls === 0 ? 0 : pricedCalls > 0 ? totalCostUsd : null;
  const componentsAvailable =
    paidCalls === 0 || (pricedCalls > 0 && !componentsPartial && unpricedCalls === 0);

  const models: SessionUsageModel[] = [...byModel.values()]
    .map((entry) => ({
      provider: entry.provider,
      providerName: entry.providerName,
      model: entry.model,
      modelLabel: entry.modelLabel,
      modelCalls: entry.modelCalls,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cacheReadTokens: entry.cacheReadTokens,
      cacheWriteTokens: entry.cacheWriteTokens,
      reasoningTokens: entry.reasoningTokens,
      totalTokens: entry.totalTokens,
      costUsd: entry.pricedCalls > 0 ? entry.costUsd : null,
      includedCalls: entry.includedCalls,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens || b.modelCalls - a.modelCalls);

  const contextPercent = activeModel.contextWindow
    ? Math.min(100, Math.round((lastContextTokens / activeModel.contextWindow) * 100))
    : null;

  return {
    botId: input.botId,
    threadId: target.threadId,
    sessionStartedAt: sessionStartedAt.toISOString(),
    lastActivityAt: lastActivityDate ? lastActivityDate.toISOString() : null,
    provider: activeModel.provider,
    providerName: activeModel.providerName,
    modelId: activeModel.modelId,
    modelLabel: activeModel.modelLabel,
    contextWindow: activeModel.contextWindow,
    contextTokens: lastContextTokens,
    contextPercent,
    inputTokens,
    outputTokens,
    reasoningTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    tokensPartial,
    costUsd,
    includedCalls,
    includedCostUsd,
    inputCostUsd: componentsAvailable ? inputCostSum : null,
    outputCostUsd: componentsAvailable ? outputCostSum : null,
    cacheReadCostUsd: componentsAvailable ? cacheReadCostSum : null,
    cacheWriteCostUsd: componentsAvailable ? cacheWriteCostSum : null,
    costEstimated,
    unpricedCalls,
    modelCalls,
    userMessages,
    assistantMessages,
    pricing: toSessionPricing(activeModel.pricing),
    models,
  };
}
