import type { Actor } from "@rakazo/contracts";
import { canonicalPiProviderId, OPENAI_COMPATIBLE_PROVIDER_ID } from "@rakazo/contracts";
import type { PrismaClient, SpendRules } from "@rakazo/db";
import { readSpendGaps } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { compatibleModelMetadata } from "../models/endpoints/compatible-model-pricing.js";
import type { ListedModelPricing } from "../models/endpoints/listed-model-details.js";
import { parseModelSecret } from "../models/model-secret.js";
import { findConnectedModelCredential, loadStoredModelSecret } from "../models/model-selection.js";
import { createOpenAiCompatibleFetch } from "../runtime/pi/models/pi-openai-compatible-provider.js";

type SecretStore = Parameters<typeof loadStoredModelSecret>[1];

export type SpendDeps = {
  prisma: PrismaClient;
  secrets: SecretStore;
  modelConnectionFetch?: typeof globalThis.fetch;
  allowPrivateEndpoint?: boolean;
};

export async function readModelSecret(deps: SpendDeps, userId: string, secretId: string) {
  const loaded = await bestEffort(
    "load model secret for usage",
    loadStoredModelSecret(deps.prisma, deps.secrets, userId, secretId),
  );
  if (loaded?.status !== "loaded") return undefined;
  try {
    return parseModelSecret(loaded.plaintext);
  } catch {
    return undefined;
  }
}

export function endpointMetadata(
  deps: SpendDeps,
  secret: Extract<ReturnType<typeof parseModelSecret>, { kind: "openai_compatible" }>,
  modelId: string,
) {
  return compatibleModelMetadata({
    baseUrl: secret.baseUrl,
    modelId,
    apiKey: secret.apiKey,
    headers: secret.headers,
    fetcher:
      deps.modelConnectionFetch ??
      createOpenAiCompatibleFetch(undefined, undefined, {
        allowPrivate: deps.allowPrivateEndpoint === true,
        allowPublic: true,
        headers: secret.headers,
      }),
  });
}

/** Current endpoint prices for models whose calls carry no price of their own. */
export async function readEndpointPricing(
  deps: SpendDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
  preferredCredentialId: string | null,
  modelIds: Iterable<string>,
): Promise<Map<string, ListedModelPricing>> {
  const prices = new Map<string, ListedModelPricing>();
  await Promise.all(
    [...modelIds].map(async (modelId) => {
      const credential = await findConnectedModelCredential(
        deps.prisma,
        deps.secrets,
        actor,
        OPENAI_COMPATIBLE_PROVIDER_ID,
        modelId,
        { preferredCredentialId },
      );
      if (!credential) return;
      const secret = await readModelSecret(deps, actor.userId, credential.secretId);
      if (secret?.kind !== "openai_compatible") return;
      const pricing = (await endpointMetadata(deps, secret, modelId))?.pricing;
      if (pricing) prices.set(modelId, pricing);
    }),
  );
  return prices;
}

/**
 * For calls recorded before billing was stored: since when each provider has been connected only
 * through a subscription sign-in. Calls after that moment can only have used it.
 */
export async function readSubscriptionSignIns(
  deps: SpendDeps,
  userId: string,
  providers: Set<string>,
): Promise<Map<string, Date>> {
  const signIns = new Map<string, Date>();
  if (providers.size === 0) return signIns;
  const credentials = await deps.prisma.userModelCredential.findMany({ where: { userId } });
  for (const provider of providers) {
    let since: Date | null = null;
    for (const credential of credentials) {
      if (canonicalPiProviderId(credential.provider) !== provider) continue;
      const secret = await readModelSecret(deps, userId, credential.secretId);
      if (secret?.kind !== "oauth" && secret?.kind !== "cli") {
        since = null;
        break;
      }
      if (!since || credential.updatedAt > since) since = credential.updatedAt;
    }
    if (since) signIns.set(provider, since);
  }
  return signIns;
}

/** What the member's usage rows cannot say by themselves, for `readUsageBreakdown`. */
export async function readSpendRules(
  deps: SpendDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
): Promise<SpendRules> {
  const gaps = await readSpendGaps(deps.prisma, actor.userId);
  const [signIns, prices] = await Promise.all([
    readSubscriptionSignIns(
      deps,
      actor.userId,
      new Set(gaps.untaggedProviders.map(canonicalPiProviderId)),
    ),
    readEndpointPricing(deps, actor, null, gaps.unpricedModels),
  ]);
  return {
    subscriptionSince: gaps.untaggedProviders.flatMap((provider) => {
      const since = signIns.get(canonicalPiProviderId(provider));
      return since ? [{ provider, since }] : [];
    }),
    endpointRates: [...prices].map(([model, price]) => ({
      model,
      input: price.input,
      output: price.output,
      cacheRead: price.cacheRead,
      cacheWrite: price.cacheWrite,
    })),
  };
}
