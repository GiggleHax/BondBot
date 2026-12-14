// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { SessionUsage } from "@rakazo/contracts";
import { flush } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sessionMock } = vi.hoisted(() => ({
  sessionMock: vi.fn<(input: { botId: string }) => Promise<SessionUsage>>(),
}));

vi.mock("../../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    usage: {
      session: {
        queryOptions: ({ input }: { input: { botId: string } }) => ({
          queryKey: ["usage", "session", input.botId],
          queryFn: () => sessionMock(input),
        }),
      },
    },
  }),
}));

import {
  formatCompactTokens,
  formatSessionCost,
  SessionUsagePopover,
} from "./session-usage-control";

let container: HTMLDivElement;
let root: Root;

function sampleUsage(overrides: Partial<SessionUsage> = {}): SessionUsage {
  return {
    botId: "bot-1",
    threadId: "thread-1",
    sessionStartedAt: "2026-12-05T11:09:00.000Z",
    lastActivityAt: "2026-12-13T11:43:00.000Z",
    provider: "openai-compatible",
    providerName: "Venice AI",
    modelId: "deepseek-v4.1-flash",
    modelLabel: "DeepSeek V4.1 Flash",
    contextWindow: 1_000_000,
    contextTokens: 79_133,
    contextPercent: 8,
    inputTokens: 46,
    outputTokens: 239,
    reasoningTokens: 0,
    cacheReadTokens: 78_848,
    cacheWriteTokens: 0,
    totalTokens: 79_133,
    tokensPartial: false,
    costUsd: 0.13,
    includedCalls: 0,
    includedCostUsd: 0,
    inputCostUsd: 0.002,
    outputCostUsd: 0.048,
    cacheReadCostUsd: 0.08,
    cacheWriteCostUsd: 0,
    costEstimated: false,
    unpricedCalls: 0,
    modelCalls: 33,
    userMessages: 2,
    assistantMessages: 33,
    pricing: {
      inputPerMillion: 0.5,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.05,
      cacheWritePerMillion: 0,
    },
    models: [
      {
        provider: "openai-compatible",
        providerName: "Venice AI",
        model: "deepseek-v4.1-flash",
        modelLabel: "DeepSeek V4.1 Flash",
        modelCalls: 33,
        inputTokens: 46,
        outputTokens: 239,
        cacheReadTokens: 78_848,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        totalTokens: 79_133,
        costUsd: 0.13,
        includedCalls: 0,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionMock.mockReset();
  vi.unstubAllGlobals();
});

async function renderUsage(
  usage: SessionUsage,
  modelSignature = "openai-compatible:deepseek-v4.1-flash:",
) {
  sessionMock.mockResolvedValue(usage);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <SessionUsagePopover botId="bot-1" modelSignature={modelSignature} />
        </QueryClientProvider>
      </I18nProvider>,
    );
  });
  await act(async () => {
    await flush();
  });
}

describe("formatting helpers", () => {
  it("formats compact token counts cleanly", () => {
    expect(formatCompactTokens(0)).toBe("0");
    expect(formatCompactTokens(450)).toBe("450");
    expect(formatCompactTokens(1_240)).toBe("1.2k");
    expect(formatCompactTokens(79_133)).toBe("79k");
    expect(formatCompactTokens(1_450_000)).toBe("1.5M");
  });

  it("formats USD costs with extra precision below one cent", () => {
    expect(formatSessionCost(null)).toBe("—");
    expect(formatSessionCost(0)).toBe("$0.00");
    expect(formatSessionCost(0.00004, { compact: true })).toBe("<$0.001");
    expect(formatSessionCost(0.0042, { compact: true })).toBe("$0.004");
    expect(formatSessionCost(0.0042)).toBe("$0.0042");
    expect(formatSessionCost(0.13)).toBe("$0.13");
  });
});

describe("SessionUsagePopover", () => {
  it("renders the compact token and cost pill and opens the detailed context panel on click", async () => {
    await renderUsage(sampleUsage());

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="session-usage-trigger"]',
    );
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toContain("79k");
    expect(trigger!.textContent).toContain("$0.13");

    await act(async () => {
      trigger!.click();
    });

    const panel = document.body.querySelector('[data-testid="session-usage-panel"]');
    expect(panel).not.toBeNull();
    expect(panel!.textContent).toContain("Session usage");
    expect(panel!.textContent).toContain("Venice AI");
    expect(panel!.textContent).toContain("DeepSeek V4.1 Flash");
    expect(panel!.textContent).toContain("79,133 / 1,000,000 (8%)");
    expect(panel!.textContent).toContain("46");
    expect(panel!.textContent).toContain("239");
    expect(panel!.textContent).toContain("78,848 / 0");
    expect(panel!.textContent).toContain("$0.13");
  });

  it("marks a partial estimate in the compact pill", async () => {
    await renderUsage(sampleUsage({ costEstimated: true, unpricedCalls: 1 }));
    const trigger = container.querySelector('[data-testid="session-usage-trigger"]');
    expect(trigger?.textContent).toContain("~$0.13+");
  });

  it("renders token count without a cost separator when the model has no pricing", async () => {
    await renderUsage(
      sampleUsage({
        costUsd: null,
        inputCostUsd: null,
        outputCostUsd: null,
        cacheReadCostUsd: null,
        cacheWriteCostUsd: null,
        pricing: null,
        unpricedCalls: 2,
      }),
    );

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="session-usage-trigger"]',
    );
    expect(trigger!.textContent).toContain("79k");
    expect(trigger!.textContent).not.toContain("·");
  });

  it("says a subscription session is in the plan instead of showing a price", async () => {
    await renderUsage(sampleUsage({ costUsd: 0, includedCalls: 33, includedCostUsd: 94.85 }));

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="session-usage-trigger"]',
    );
    expect(trigger!.textContent).toContain("In plan");
    expect(trigger!.textContent).not.toContain("$");

    await act(async () => {
      trigger!.click();
    });
    const panel = document.body.querySelector('[data-testid="session-usage-panel"]');
    expect(panel!.textContent).toContain(
      "Subscription calls are not counted. At list price they would be $94.85.",
    );
    // No "$0.00" beside the token counts.
    expect(panel!.textContent).not.toContain("$0.00");
  });

  it("shows money spent and marks the subscription model as in plan", async () => {
    const [venice] = sampleUsage().models;
    await renderUsage(
      sampleUsage({
        costUsd: 5.4,
        includedCalls: 7,
        includedCostUsd: 94.85,
        models: [
          { ...venice!, costUsd: 5.4 },
          {
            ...venice!,
            model: "grok-4.7",
            modelLabel: "Grok 4.7",
            costUsd: null,
            includedCalls: 7,
          },
        ],
      }),
    );

    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="session-usage-trigger"]',
    );
    expect(trigger!.textContent).toContain("$5.40");

    await act(async () => {
      trigger!.click();
    });
    const rows = [...document.body.querySelectorAll('[data-testid="session-usage-panel"] li')];
    expect(rows.map((row) => row.textContent)).toEqual([
      "DeepSeek V4.1 Flash79k$5.40",
      "Grok 4.779kIn plan",
    ]);
  });
});
