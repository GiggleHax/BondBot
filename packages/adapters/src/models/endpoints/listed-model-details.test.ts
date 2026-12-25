import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearCompatibleModelPricingCache,
  compatibleModelMetadata,
} from "./compatible-model-pricing.js";
import { listedModelDetails, listedModelPricing } from "./listed-model-details.js";

afterEach(() => {
  clearCompatibleModelPricingCache();
});

describe("listedModelDetails", () => {
  it("prefers a display name and ignores invalid labels without losing capabilities", () => {
    expect(listedModelDetails({ display_name: "  Fast Chat ", name: "Other" })).toEqual({
      displayName: "Fast Chat",
    });
    expect(listedModelDetails({ display_name: " ", name: "Local Chat" })).toEqual({
      displayName: "Local Chat",
    });
    expect(
      listedModelDetails({ display_name: 42, name: "x".repeat(600), max_tokens: 1000 }),
    ).toEqual({ maxTokens: 1000 });
  });

  it.each(["\ud800", "\u200b", "Local\u202eChat"])("ignores unsafe names: %j", (name) => {
    expect(listedModelDetails({ name, max_tokens: 1000 })).toEqual({ maxTokens: 1000 });
  });

  it("reads capabilities and token limits from an Anthropic-style list", () => {
    expect(
      listedModelDetails({
        id: "fixture",
        max_input_tokens: 1_000_000,
        max_tokens: 128_000,
        capabilities: { image_input: { supported: false }, thinking: { supported: true } },
      }),
    ).toEqual({ contextWindow: 1_000_000, maxTokens: 128_000, images: false, reasoning: true });
  });

  it("reads modalities and parameters from an OpenRouter-style list", () => {
    expect(
      listedModelDetails({
        id: "fixture",
        context_length: 200_000,
        top_provider: { max_completion_tokens: 64_000 },
        architecture: { input_modalities: ["text", "image"] },
        supported_parameters: ["tools"],
      }),
    ).toEqual({ contextWindow: 200_000, maxTokens: 64_000, images: true, reasoning: false });
  });

  it("distinguishes no usable reasoning efforts from an unreadable list", () => {
    const reasoning = (levels: unknown) =>
      listedModelDetails({ supported_reasoning_levels: levels }).reasoning;
    expect(reasoning([])).toBe(false);
    expect(reasoning([{ effort: "future" }])).toBe(false);
    expect(reasoning([{ effort: null }])).toBeUndefined();
    expect(reasoning(undefined)).toBeUndefined();
  });

  it("keeps the context window when the output limit leaves no room for input", () => {
    expect(
      listedModelDetails({
        max_input_tokens: 8_000,
        max_tokens: 8_000,
        capabilities: { image_input: { supported: true } },
      }),
    ).toEqual({ contextWindow: 8_000, images: true });
  });

  it("reads context limit and capabilities from a Venice-style model_spec", () => {
    expect(
      listedModelDetails({
        id: "deepseek-v4.1-flash",
        model_spec: {
          availableContextTokens: 1_000_000,
          capabilities: { supportsVision: true, supportsReasoning: true },
        },
      }),
    ).toEqual({ contextWindow: 1_000_000, images: true, reasoning: true });
  });
});

describe("listedModelPricing", () => {
  it("reads USD per-1M-token rates from Venice-style model_spec.pricing", () => {
    expect(
      listedModelPricing({
        id: "llama-3.2-3b",
        model_spec: {
          pricing: {
            input: { usd: 0.15 },
            output: { usd: 0.6 },
            cache_input: { usd: 0.015 },
            cache_write: { usd: 0.18 },
          },
        },
      }),
    ).toEqual({ input: 0.15, output: 0.6, cacheRead: 0.015, cacheWrite: 0.18 });
  });
});

describe("compatibleModelMetadata", () => {
  it("fetches and caches compatible pricing and context window from /models", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        data: [
          {
            id: "venice-uncensored",
            model_spec: {
              availableContextTokens: 131_072,
              pricing: {
                input: { usd: 0.2 },
                output: { usd: 0.9 },
                cache_input: { usd: 0.05 },
              },
            },
          },
        ],
      }),
    );

    const first = await compatibleModelMetadata({
      baseUrl: "https://api.venice.ai/api/v1",
      modelId: "venice-uncensored",
      apiKey: "fake-key",
      fetcher: fetcher as unknown as typeof fetch,
    });
    const second = await compatibleModelMetadata({
      baseUrl: "https://api.venice.ai/api/v1",
      modelId: "venice-uncensored",
      apiKey: "fake-key",
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      details: { contextWindow: 131_072 },
      pricing: { input: 0.2, output: 0.9, cacheRead: 0.05, cacheWrite: 0 },
    });
    expect(second).toEqual(first);
  });
});

it("shares one catalog request across models but isolates keys and custom headers", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      data: ["first", "second"].map((id) => ({
        id,
        context_length: 8192 * fetcher.mock.calls.length,
      })),
    }),
  );
  const input = {
    baseUrl: "https://api.venice.ai/api/v1",
    apiKey: "one",
    fetcher: fetcher as typeof fetch,
  };
  const results = await Promise.all(
    ["first", "second"].map((modelId) => compatibleModelMetadata({ ...input, modelId })),
  );
  expect(results.map((entry) => entry?.details?.contextWindow)).toEqual([8192, 8192]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const other = { ...input, modelId: "first", apiKey: "two" };
  expect((await compatibleModelMetadata(other))?.details?.contextWindow).toBe(16384);
  expect(
    (await compatibleModelMetadata({ ...other, headers: { "X-Team": "other" } }))?.details
      ?.contextWindow,
  ).toBe(24576);
});

it("keeps valid output-only rates and rejects blank or overflowing prices", () => {
  const quote = (completion: string) =>
    listedModelPricing({ pricing: { prompt: "0", completion } });
  expect(quote("0.000001")?.output).toBe(1);
  expect(quote("1e308")).toBeUndefined();
  expect(listedModelPricing({ pricing: { prompt: "0.000001", completion: " " } })).toBeUndefined();
});

describe("listedModelPricing", () => {
  it.each(["", "  ", "1e308"])("ignores invalid completion prices (%j)", (completion) => {
    expect(listedModelPricing({ pricing: { prompt: "0.000001", completion } })).toBeUndefined();
  });

  it("keeps an explicit zero completion price", () => {
    expect(listedModelPricing({ pricing: { prompt: "0.000001", completion: "0" } })).toMatchObject({
      input: 1,
      output: 0,
    });
  });

  it("ignores a tier whose unit conversion overflows", () => {
    const input = { price: { USD: 1 }, units: 1e-305 };
    const output = { price: { USD: 1 }, units: 1 };
    const providers = { example: { pricing: [{ tokens: { input, output } }] } };
    expect(listedModelPricing({ providers })).toBeUndefined();
  });
});
