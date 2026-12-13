import { cancelResponseBody, readBoundedJsonResponse } from "@rakazo/core";
import type { ListedModelDetails, ListedModelPricing } from "./listed-model-details.js";
import { listedModelDetails, listedModelPricing } from "./listed-model-details.js";
import { normalizeOpenAiCompatibleBaseUrl } from "./openai-compatible-url.js";

const COMPATIBLE_PRICING_TTL_MS = 15 * 60_000;
const COMPATIBLE_PRICING_FAILURE_TTL_MS = 10 * 60_000;
const COMPATIBLE_PRICING_MAX_BYTES = 8 * 1024 * 1024;
const COMPATIBLE_PRICING_TIMEOUT_MS = 4_000;

export type CompatibleModelCatalogEntry = {
  pricing?: ListedModelPricing;
  details?: ListedModelDetails;
};

type CacheBucket = {
  expiresAt: number;
  entries: Map<string, CompatibleModelCatalogEntry>;
};

const compatibleCatalogCache = new Map<string, CacheBucket>();

function isReservedTestHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "example.com" ||
    lower === "example.org" ||
    lower === "example.net" ||
    lower.endsWith(".example") ||
    lower.endsWith(".invalid") ||
    lower.endsWith(".test")
  );
}

/** Populate the in-memory catalog cache from an already-fetched `/models` payload. */
export function cacheCompatibleModelsPayload(
  baseUrl: string,
  payload: unknown,
  now = Date.now(),
): Map<string, CompatibleModelCatalogEntry> {
  const normalized = normalizeOpenAiCompatibleBaseUrl(baseUrl).replace(/\/+$/, "");
  const entries = new Map<string, CompatibleModelCatalogEntry>();
  const list =
    payload && typeof payload === "object"
      ? Array.isArray((payload as { data?: unknown[] }).data)
        ? (payload as { data: unknown[] }).data
        : Array.isArray((payload as { models?: unknown[] }).models)
          ? (payload as { models: unknown[] }).models
          : []
      : [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const raw = item as { id?: unknown; slug?: unknown; providers?: unknown };
    const id =
      typeof raw.id === "string"
        ? raw.id.trim()
        : typeof raw.slug === "string"
          ? raw.slug.trim()
          : "";
    if (!id) continue;
    const pricing = listedModelPricing(item);
    const details = listedModelDetails(item);
    const hasDetails = Object.keys(details).length > 0;
    if (pricing || hasDetails) {
      entries.set(id, {
        ...(pricing ? { pricing } : {}),
        ...(hasDetails ? { details } : {}),
      });
    }
    if (raw.providers && typeof raw.providers === "object" && !Array.isArray(raw.providers)) {
      for (const slug of Object.keys(raw.providers)) {
        const providerPricing = listedModelPricing(item, slug);
        if (providerPricing || hasDetails) {
          entries.set(`${slug}/${id}`, {
            ...(providerPricing ? { pricing: providerPricing } : {}),
            ...(hasDetails ? { details } : {}),
          });
        }
      }
    }
  }
  compatibleCatalogCache.set(normalized, {
    expiresAt: now + COMPATIBLE_PRICING_TTL_MS,
    entries,
  });
  return entries;
}

/** Read and cache per-1M-token pricing and model limits from a compatible provider's `/models` catalog. */
export async function compatibleModelMetadata(input: {
  baseUrl: string;
  modelId: string;
  apiKey?: string;
  headers?: Record<string, string>;
  fetcher?: typeof fetch;
  allowTestHosts?: boolean;
}): Promise<CompatibleModelCatalogEntry | undefined> {
  let normalized: string;
  let hostname: string;
  try {
    normalized = normalizeOpenAiCompatibleBaseUrl(input.baseUrl).replace(/\/+$/, "");
    hostname = new URL(normalized).hostname;
  } catch {
    return undefined;
  }
  const modelId = input.modelId.trim();
  if (!modelId) return undefined;
  const cached = compatibleCatalogCache.get(normalized);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.entries.get(modelId);
  if (!input.allowTestHosts && isReservedTestHost(hostname)) return undefined;
  try {
    const requestHeaders: Record<string, string> = { Accept: "application/json", ...input.headers };
    if (input.apiKey?.trim()) requestHeaders.Authorization = `Bearer ${input.apiKey.trim()}`;
    const transport = input.fetcher ?? globalThis.fetch;
    const response = await transport(`${normalized}/models`, {
      headers: requestHeaders,
      redirect: "error",
      signal: AbortSignal.timeout(COMPATIBLE_PRICING_TIMEOUT_MS),
    });
    if (!response.ok) {
      cancelResponseBody(response);
      compatibleCatalogCache.set(normalized, {
        expiresAt: now + COMPATIBLE_PRICING_FAILURE_TTL_MS,
        entries: cached?.entries ?? new Map(),
      });
      return cached?.entries.get(modelId);
    }
    const payload = await readBoundedJsonResponse(response, COMPATIBLE_PRICING_MAX_BYTES);
    const entries = cacheCompatibleModelsPayload(normalized, payload, now);
    return entries.get(modelId);
  } catch {
    compatibleCatalogCache.set(normalized, {
      expiresAt: now + COMPATIBLE_PRICING_FAILURE_TTL_MS,
      entries: cached?.entries ?? new Map(),
    });
    return cached?.entries.get(modelId);
  }
}

/** Read and cache per-1M-token pricing from a compatible provider's `/models` catalog. */
export async function compatibleModelPricing(
  baseUrl: string,
  modelId: string,
  apiKey?: string,
  headers?: Record<string, string>,
  fetcher?: typeof fetch,
): Promise<ListedModelPricing | undefined> {
  const entry = await compatibleModelMetadata({ baseUrl, modelId, apiKey, headers, fetcher });
  return entry?.pricing;
}

export function clearCompatibleModelPricingCache(): void {
  compatibleCatalogCache.clear();
}
