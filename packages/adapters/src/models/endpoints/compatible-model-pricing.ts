import { createHash } from "node:crypto";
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

type Connection = {
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
};

type CacheBucket = {
  pending?: Promise<void>;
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

// One catalog per connection. Never keep raw credentials in a cache key.
function catalogKey(normalized: string, input: Connection): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        normalized,
        input.apiKey?.trim() ?? "",
        Object.entries(input.headers ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      ]),
    )
    .digest("hex");
}

function storeCatalog(key: string, bucket: CacheBucket) {
  compatibleCatalogCache.delete(key);
  if (compatibleCatalogCache.size >= 64) {
    const oldest = compatibleCatalogCache.keys().next();
    if (!oldest.done) compatibleCatalogCache.delete(oldest.value);
  }
  compatibleCatalogCache.set(key, bucket);
}

function parseCatalog(payload: unknown) {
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
  return entries;
}

/** Only publish a completed probe, including every page. */
export function cacheCompatibleModelsPayload(input: Connection, payload: unknown) {
  const normalized = normalizeOpenAiCompatibleBaseUrl(input.baseUrl).replace(/\/+$/, "");
  storeCatalog(catalogKey(normalized, input), {
    expiresAt: Date.now() + COMPATIBLE_PRICING_TTL_MS,
    entries: parseCatalog(payload),
  });
}

type Lookup = Connection & {
  modelId: string;
  fetcher?: typeof fetch;
  allowTestHosts?: boolean;
};

/** Concurrent bots share the fetch, then each reads its own model. */
export async function compatibleModelMetadata(
  input: Lookup,
): Promise<CompatibleModelCatalogEntry | undefined> {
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
  const key = catalogKey(normalized, input);
  const cached = compatibleCatalogCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.entries.get(modelId);
  if (!input.allowTestHosts && isReservedTestHost(hostname)) return undefined;
  const bucket: CacheBucket = cached ?? {
    expiresAt: 0,
    entries: new Map<string, CompatibleModelCatalogEntry>(),
  };
  if (!bucket.pending) {
    storeCatalog(key, bucket);
    bucket.pending = refreshCatalog(normalized, input, bucket).finally(() => {
      delete bucket.pending;
    });
  }
  await bucket.pending;
  return bucket.entries.get(modelId);
}

async function refreshCatalog(normalized: string, input: Lookup, bucket: CacheBucket) {
  bucket.expiresAt = 0;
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
    } else {
      const payload = await readBoundedJsonResponse(response, COMPATIBLE_PRICING_MAX_BYTES);
      bucket.entries = parseCatalog(payload);
      bucket.expiresAt = Date.now() + COMPATIBLE_PRICING_TTL_MS;
      return;
    }
  } catch {
    // Keep this connection's last known rates during a temporary outage.
  }
  bucket.expiresAt = Date.now() + COMPATIBLE_PRICING_FAILURE_TTL_MS;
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
