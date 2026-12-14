import { clearCompatibleModelPricingCache, serializeModelSecret } from "@rakazo/adapters";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { readSessionUsage } from "./session-usage.js";

afterEach(() => {
  clearCompatibleModelPricingCache();
});

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "user@example.test",
  isDeploymentOwner: false,
};

function makeDeps(options: {
  botModel?: { provider: string | null; modelId: string | null; credentialId?: string | null };
  secretPlaintext?: string;
  clearedAt?: Date | null;
  threadCreatedAt?: Date;
  userMessages?: number;
  assistantMessages?: number;
  lastMessageAt?: Date | null;
  records?: Array<Record<string, unknown>>;
  modelConnectionFetch?: typeof fetch;
}): RouterDeps {
  const threadCreatedAt = options.threadCreatedAt ?? new Date("2026-12-05T10:00:00Z");
  const botRow = {
    id: "bot-1",
    spaceId: "space-1",
    userId: "user-1",
    name: "Venice Helper",
    description: "",
    instructions: "",
    color: "#3366ff",
    avatarSet: "bot",
    notifyOnFinish: true,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    parentBotId: null,
    memoryScope: "isolated",
    voiceId: null,
    autoSpeak: false,
    modelProvider: options.botModel?.provider ?? null,
    modelId: options.botModel?.modelId ?? null,
    modelCredentialId: options.botModel?.credentialId ?? null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    crossSpaceCommunication: true,
    dailyCheckIns: true,
    fleetManagement: true,
    replyMode: "chat",
    disabledBuiltinTools: [],
    webhookSecretId: null,
    spawnKey: null,
    conversationMode: "shared",
    createdAt: threadCreatedAt,
    updatedAt: threadCreatedAt,
    thread: {
      id: "thread-1",
      reads: [],
      messages: [],
    },
    memberThreads: [],
    computer: null,
    runs: [],
    incomingCalls: [],
  };

  const credential = options.secretPlaintext
    ? {
        id: "cred-1",
        userId: "user-1",
        provider: options.botModel?.provider ?? "openai-compatible",
        label: "Venice AI",
        secretId: "secret-1",
        defaultModel: options.botModel?.modelId ?? null,
        thinkingLevel: null,
        supportsImages: false,
        isDefault: true,
        updatedAt: threadCreatedAt,
        createdAt: threadCreatedAt,
      }
    : null;

  const prisma = {
    bot: {
      findFirst: vi.fn(async () => botRow),
    },
    thread: {
      findUniqueOrThrow: vi.fn(async () => ({ createdAt: threadCreatedAt })),
    },
    event: {
      findFirst: vi.fn(async () => (options.clearedAt ? { createdAt: options.clearedAt } : null)),
    },
    message: {
      count: vi.fn(async ({ where }: { where: { role: string } }) =>
        where.role === "user" ? (options.userMessages ?? 0) : (options.assistantMessages ?? 0),
      ),
      findFirst: vi.fn(async () =>
        options.lastMessageAt ? { createdAt: options.lastMessageAt } : null,
      ),
    },
    run: {
      findMany: vi.fn(async () => [{ id: "run-1" }, { id: "run-2" }]),
    },
    usageRecord: {
      findMany: vi.fn(async () => options.records ?? []),
    },
    userModelCredential: {
      findMany: vi.fn(async () => (credential ? [credential] : [])),
    },
    userModelPreference: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
    },
    secret: {
      findFirst: vi.fn(async () =>
        options.secretPlaintext ? { id: "secret-1", ciphertext: "sealed" } : null,
      ),
    },
    spaceMember: {
      findUnique: vi.fn(async () => null),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => null),
    },
  };

  return {
    prisma: prisma as unknown as RouterDeps["prisma"],
    secrets: {
      load: vi.fn(async () => options.secretPlaintext ?? ""),
    } as unknown as RouterDeps["secrets"],
    env: {
      defaultProvider: "openrouter",
      defaultModel: "anthropic/claude-haiku-5.5",
      mcpAllowPrivateEndpoint: false,
    } as unknown as RouterDeps["env"],
    modelConnectionFetch: options.modelConnectionFetch,
  } as unknown as RouterDeps;
}

describe("readSessionUsage", () => {
  it("computes Venice AI pricing, context usage, and token/cost breakdowns", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        data: [
          {
            id: "deepseek-v4.1-flash",
            model_spec: {
              availableContextTokens: 1_000_000,
              pricing: {
                input: { usd: 0.5 },
                output: { usd: 2.0 },
                cache_input: { usd: 0.05 },
                cache_write: { usd: 0 },
              },
            },
          },
        ],
      }),
    );

    const deps = makeDeps({
      botModel: { provider: "openai-compatible", modelId: "deepseek-v4.1-flash" },
      secretPlaintext: serializeModelSecret({
        kind: "openai_compatible",
        baseUrl: "https://api.venice.ai/api/v1",
        apiKey: "venice-key",
        enabledModelIds: ["deepseek-v4.1-flash"],
      }),
      clearedAt: new Date("2026-12-13T10:00:00Z"),
      userMessages: 2,
      assistantMessages: 3,
      lastMessageAt: new Date("2026-12-13T11:43:00Z"),
      modelConnectionFetch: fetchMock as unknown as typeof fetch,
      records: [
        {
          provider: "openai-compatible",
          model: "deepseek-v4.1-flash",
          inputTokens: 1000,
          outputTokens: 500,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          cacheWrite1hTokens: 0,
          reasoningTokens: 100,
          totalTokens: 1500,
          costUsd: null, // tests fallback estimation from Venice /models pricing
          costSource: null,
          pricingSnapshot: null,
          operationKind: "answer",
          createdAt: new Date("2026-12-13T11:00:00Z"),
        },
        {
          provider: "openai-compatible",
          model: "deepseek-v4.1-flash",
          inputTokens: 46,
          outputTokens: 239,
          cacheReadTokens: 78_848,
          cacheWriteTokens: 0,
          cacheWrite1hTokens: 0,
          reasoningTokens: 0,
          totalTokens: 79_133,
          costUsd: 0.0044434,
          costSource: "pi-catalog-estimate",
          pricingSnapshot: { input: 0.5, output: 2.0, cacheRead: 0.05, cacheWrite: 0 },
          operationKind: "answer",
          createdAt: new Date("2026-12-13T11:42:00Z"),
        },
      ],
    });

    const result = await readSessionUsage(deps, actor, { botId: "bot-1" });

    expect(result.providerName).toBe("Venice AI");
    expect(result.modelId).toBe("deepseek-v4.1-flash");
    expect(result.contextWindow).toBe(1_000_000);
    expect(result.contextTokens).toBe(79_133);
    expect(result.contextPercent).toBe(8);
    expect(result.inputTokens).toBe(1_046);
    expect(result.outputTokens).toBe(739);
    expect(result.cacheReadTokens).toBe(78_848);
    expect(result.reasoningTokens).toBe(100);
    expect(result.totalTokens).toBe(80_633);
    expect(result.costEstimated).toBe(true);
    expect(result.unpricedCalls).toBe(0);
    expect(result.costUsd).toBeCloseTo(0.0015 + 0.0044434, 6);
    expect(result.inputCostUsd).toBeCloseTo((1046 * 0.5) / 1_000_000, 7);
    expect(result.outputCostUsd).toBeCloseTo((739 * 2.0) / 1_000_000, 7);
    expect(result.cacheReadCostUsd).toBeCloseTo((78_848 * 0.05) / 1_000_000, 7);
    expect(result.userMessages).toBe(2);
    expect(result.assistantMessages).toBe(3);
    expect(result.modelCalls).toBe(2);
    expect(result.pricing).toEqual({
      inputPerMillion: 0.5,
      outputPerMillion: 2.0,
      cacheReadPerMillion: 0.05,
      cacheWritePerMillion: 0,
    });
  });

  it("filters runs since the latest thread.cleared boundary and handles empty sessions", async () => {
    const clearedAt = new Date("2026-12-13T12:00:00Z");
    const deps = makeDeps({
      botModel: { provider: "anthropic", modelId: "claude-sonnet-4-5" },
      clearedAt,
      records: [],
    });

    const result = await readSessionUsage(deps, actor, { botId: "bot-1" });

    expect(result.sessionStartedAt).toBe(clearedAt.toISOString());
    expect(result.totalTokens).toBe(0);
    expect(result.costUsd).toBe(0);
    expect(result.contextPercent).toBe(result.contextWindow ? 0 : null);
    expect(deps.prisma.run.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          spaceId: actor.spaceId,
          createdAt: { gte: clearedAt },
          OR: expect.arrayContaining([{ threadId: "thread-1" }]),
        }),
      }),
    );
    expect(deps.prisma.usageRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ runId: { in: ["run-1", "run-2"] } }]),
        }),
      }),
    );
  });
});

it("labels stored estimates and does not charge free calls at catalog rates", async () => {
  const row = {
    provider: "openai-compatible",
    model: "sample",
    inputTokens: 1000,
    outputTokens: 1000,
    pricingSnapshot: { input: 1, output: 2 },
    createdAt: new Date(),
    operationKind: "answer",
  };
  const deps = makeDeps({
    botModel: { provider: row.provider, modelId: row.model },
    records: [
      { ...row, costUsd: 0.003, costSource: "pi-catalog-estimate" },
      { ...row, costUsd: null, costSource: "free-endpoint" },
    ],
  });
  expect(await readSessionUsage(deps, actor, { botId: "bot-1" })).toMatchObject({
    costEstimated: true,
    costUsd: 0.003,
    unpricedCalls: 0,
    inputCostUsd: 0.001,
    outputCostUsd: 0.002,
  });
});

function usageRow(overrides: Record<string, unknown>) {
  return {
    provider: "xai",
    model: "grok-4.7",
    inputTokens: 1000,
    outputTokens: 1000,
    pricingSnapshot: { input: 2, output: 6 },
    costUsd: 0.008,
    costSource: "pi-catalog-estimate",
    billing: null,
    operationKind: "answer",
    createdAt: new Date("2026-12-05T12:00:00Z"),
    ...overrides,
  };
}

/** A subscription sign-in for `xai`, last saved when the thread was created (2026-12-05 10:00Z). */
function subscriptionDeps(records: Array<Record<string, unknown>>) {
  return makeDeps({
    botModel: { provider: "xai", modelId: "grok-4.7" },
    secretPlaintext: serializeModelSecret({
      kind: "oauth",
      credential: {
        type: "oauth",
        access: "access-token",
        refresh: "refresh-token",
        expires: Date.parse("2027-01-01T00:00:00Z"),
      },
    }),
    records,
  });
}

it("keeps subscription calls out of the cost and reports their list price apart", async () => {
  const result = await readSessionUsage(
    subscriptionDeps([
      usageRow({ billing: "subscription" }),
      usageRow({ billing: "api_key", costUsd: 0.5 }),
    ]),
    actor,
    { botId: "bot-1" },
  );

  expect(result.costUsd).toBeCloseTo(0.5, 9);
  expect(result.includedCostUsd).toBeCloseTo(0.008, 9);
  expect(result.models[0]?.costUsd).toBeCloseTo(0.5, 9);
  expect(result.models[0]?.includedCalls).toBe(1);
  expect(result.totalTokens).toBe(4000);
});

it("costs nothing when every call was covered by a subscription", async () => {
  const result = await readSessionUsage(
    subscriptionDeps([usageRow({ billing: "subscription" })]),
    actor,
    { botId: "bot-1" },
  );

  expect(result.costUsd).toBe(0);
  expect(result.costEstimated).toBe(false);
  expect(result.unpricedCalls).toBe(0);
  expect(result.inputCostUsd).toBe(0);
  expect(result.models[0]?.costUsd).toBeNull();
});

it("treats untagged calls as subscription only while the sign-in predates them", async () => {
  const result = await readSessionUsage(
    subscriptionDeps([
      usageRow({ createdAt: new Date("2026-12-05T12:00:00Z") }),
      // Before the sign-in was saved: some other connection paid for this one.
      usageRow({ createdAt: new Date("2026-12-05T09:00:00Z"), costUsd: 0.25 }),
    ]),
    actor,
    { botId: "bot-1" },
  );

  expect(result.includedCostUsd).toBeCloseTo(0.008, 9);
  expect(result.costUsd).toBeCloseTo(0.25, 9);
});

it("prices every model the endpoint lists, not only the one in use", async () => {
  const listed = (id: string, input: number) => ({
    id,
    model_spec: { pricing: { input: { usd: input }, output: { usd: 0 } } },
  });
  const fetchMock = vi.fn(async () =>
    Response.json({ data: [listed("current-model", 1), listed("earlier-model", 3)] }),
  );
  const row = usageRow({
    provider: "openai-compatible",
    billing: "custom_endpoint",
    costUsd: null,
    costSource: null,
    pricingSnapshot: null,
    inputTokens: 1_000_000,
    outputTokens: 0,
  });
  const deps = makeDeps({
    botModel: { provider: "openai-compatible", modelId: "current-model" },
    secretPlaintext: serializeModelSecret({
      kind: "openai_compatible",
      baseUrl: "https://api.venice.ai/api/v1",
      apiKey: "venice-key",
      enabledModelIds: ["current-model"],
    }),
    modelConnectionFetch: fetchMock as unknown as typeof fetch,
    records: [
      { ...row, model: "current-model" },
      { ...row, model: "earlier-model" },
    ],
  });

  const result = await readSessionUsage(deps, actor, { botId: "bot-1" });

  expect(result.unpricedCalls).toBe(0);
  expect(result.costUsd).toBeCloseTo(4, 9);
});
