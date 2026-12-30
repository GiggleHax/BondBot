import { Trans, useLingui } from "@lingui/react/macro";
import type { SessionUsage } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { useSpaceQueries } from "../../../../lib/query/query";

/** Formats a token count as a compact header label (e.g. `450`, `1.2k`, `79k`, `1.4M`). */
export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens < 1_000) return String(Math.round(tokens));
  if (tokens < 10_000) {
    const k = Math.round((tokens / 1_000) * 10) / 10;
    return `${String(k).replace(/\.0$/, "")}k`;
  }
  if (tokens < 1_000_000) return `${Math.round(tokens / 1_000)}k`;
  const m = Math.round((tokens / 1_000_000) * 10) / 10;
  return `${String(m).replace(/\.0$/, "")}M`;
}

const numberFormatCache = new Map<string, Intl.NumberFormat>();
const dateFormatCache = new Map<string, Intl.DateTimeFormat>();

function getNumberFormatter(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = options
    ? `${locale}|${options.style ?? ""}|${options.currency ?? ""}|${options.minimumFractionDigits ?? ""}|${options.maximumFractionDigits ?? ""}`
    : locale;
  let fmt = numberFormatCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, options);
    numberFormatCache.set(key, fmt);
  }
  return fmt;
}

function getUsdFormatter(
  locale: string,
  minimumFractionDigits: number,
  maximumFractionDigits = minimumFractionDigits,
): Intl.NumberFormat {
  return getNumberFormatter(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits,
    maximumFractionDigits,
  });
}

function getSessionDateFormatter(locale: string): Intl.DateTimeFormat {
  let fmt = dateFormatCache.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    dateFormatCache.set(locale, fmt);
  }
  return fmt;
}

/** Formats a USD cost for compact pills (3 decimals below 1 cent) or detailed rows (4 decimals below 1 cent). */
export function formatSessionCost(
  costUsd: number | null | undefined,
  options: { compact?: boolean; locale?: string } = {},
): string {
  if (costUsd == null || !Number.isFinite(costUsd)) return "—";
  const locale = options.locale ?? "en-US";
  if (costUsd === 0) {
    return getUsdFormatter(locale, 2).format(0);
  }
  const threshold = options.compact ? 0.001 : 0.0001;
  if (costUsd > 0 && costUsd < threshold) {
    const formattedFloor = getUsdFormatter(locale, options.compact ? 3 : 4).format(threshold);
    return `<${formattedFloor}`;
  }
  if (costUsd < 0.01) {
    const digits = options.compact ? 3 : 4;
    return getUsdFormatter(locale, digits).format(costUsd);
  }
  return getUsdFormatter(locale, 2).format(costUsd);
}

function formatRatePerMillion(rate: number, locale: string): string {
  if (rate === 0) return "$0";
  if (rate < 0.01) {
    return getUsdFormatter(locale, 3, 4).format(rate);
  }
  return getUsdFormatter(locale, 2, 3).format(rate);
}

function contextTone(percent: number | null): { text: string; fill: string } {
  if (percent !== null && percent >= 90) {
    return { text: "text-destructive", fill: "bg-destructive" };
  }
  if (percent !== null && percent >= 70) {
    return { text: "text-warning", fill: "bg-warning" };
  }
  return { text: "text-foreground", fill: "bg-foreground/75" };
}

export function ContextRing({ percent }: { percent: number | null }) {
  const clamped = Math.max(0, Math.min(100, percent ?? 0));
  const radius = 5.5;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const tone = contextTone(percent);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`size-3.5 shrink-0 -rotate-90 ${tone.text}`}
    >
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="opacity-20"
      />
      {clamped > 0 ? (
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      ) : null}
    </svg>
  );
}

function UsageStat({ label, value, meta }: { label: string; value: string; meta?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium text-foreground tabular-nums" title={value}>
        <span>{value}</span>
        {meta ? <span className="ms-1 font-normal text-muted-foreground">{meta}</span> : null}
      </dd>
    </div>
  );
}

export function SessionUsagePopover({
  botId,
  modelSignature,
  trigger,
  side = "bottom",
  align = "center",
  enabled = true,
}: {
  botId: string;
  modelSignature?: string;
  trigger?: (summary: {
    data: SessionUsage;
    tokensText: string;
    costText: string | null;
    ariaLabel: string;
  }) => ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  enabled?: boolean;
}) {
  const { t, i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const queries = useSpaceQueries();
  const { data, isError, refetch } = useQuery({
    ...queries.usage.session.queryOptions({ input: { botId } }),
    enabled: enabled && Boolean(botId),
    staleTime: 10_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const previousModelRef = useRef(modelSignature);
  useEffect(() => {
    if (previousModelRef.current === modelSignature) return;
    previousModelRef.current = modelSignature;
    if (enabled && botId) void refetch();
  }, [modelSignature, enabled, botId, refetch]);

  if (!enabled || isError || !data) return null;

  const locale = i18n.locale;
  const countFmt = getNumberFormatter(locale);
  const dateFmt = getSessionDateFormatter(locale);
  const count = (value: number) => countFmt.format(value);

  const tokensText = `${formatCompactTokens(data.totalTokens)}${data.tokensPartial ? "+" : ""}`;
  // Plan/subscription sessions do not cost per-call money; hide the usage/cost pill unless
  // paid API usage actually occurred.
  const allIncluded = data.includedCalls > 0 && data.includedCalls === data.modelCalls;
  if (allIncluded || (data.includedCalls > 0 && !(data.costUsd != null && data.costUsd > 0))) {
    return null;
  }
  const includedCostText = formatSessionCost(data.includedCostUsd, { locale });
  const sessionCost = (compact: boolean) =>
    data.costUsd == null
      ? null
      : `${data.costEstimated ? "~" : ""}${formatSessionCost(data.costUsd, { compact, locale })}${data.unpricedCalls > 0 ? "+" : ""}`;
  const costText = sessionCost(true);
  const fullCostText = sessionCost(false) ?? "—";

  const ariaLabel = costText
    ? t`Session usage: ${tokensText} tokens, ${costText}. Open details.`
    : t`Session usage: ${tokensText} tokens. Open details.`;

  const cacheCostSum =
    data.cacheReadCostUsd != null || data.cacheWriteCostUsd != null
      ? (data.cacheReadCostUsd ?? 0) + (data.cacheWriteCostUsd ?? 0)
      : null;
  const cacheCostMeta =
    !allIncluded &&
    cacheCostSum !== null &&
    (data.cacheReadTokens > 0 || data.cacheWriteTokens > 0 || cacheCostSum > 0)
      ? formatSessionCost(cacheCostSum, { locale })
      : null;

  const tone = contextTone(data.contextPercent);

  const triggerElement = trigger ? (
    trigger({ data, tokensText, costText, ariaLabel })
  ) : (
    <Button
      variant="floating"
      size="lg"
      data-testid="session-usage-trigger"
      aria-label={ariaLabel}
      className="app-no-drag shrink-0 gap-1.5 rounded-full px-2.5 text-body-sm tabular-nums max-md:hidden"
    >
      <ContextRing percent={data.contextPercent} />
      <span className="font-medium text-foreground">{tokensText}</span>
      {costText !== null ? <span className="text-muted-foreground">{costText}</span> : null}
    </Button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={triggerElement} />
      <PopoverContent
        side={side}
        align={align}
        data-testid="session-usage-panel"
        className="app-no-drag w-[min(360px,calc(100vw-24px))] gap-3 p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-medium text-foreground">
            <Trans>Session usage</Trans>
          </span>
          <span className="text-body font-medium text-foreground tabular-nums">{fullCostText}</span>
        </div>

        {data.contextWindow !== null ? (
          <div className="space-y-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all duration-200 ${tone.fill}`}
                style={{ width: `${Math.max(0, Math.min(100, data.contextPercent ?? 0))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-caption text-muted-foreground tabular-nums">
              <span>
                <Trans>Context window</Trans>
              </span>
              <span>
                {count(data.contextTokens)} / {count(data.contextWindow)} (
                {data.contextPercent ?? 0}%)
              </span>
            </div>
          </div>
        ) : null}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-body-sm">
          <UsageStat label={t`Provider`} value={data.providerName ?? "—"} />
          <UsageStat label={t`Model`} value={data.modelLabel ?? data.modelId ?? "—"} />
          <UsageStat
            label={t`Input tokens`}
            value={count(data.inputTokens)}
            meta={
              !allIncluded && data.inputCostUsd != null
                ? formatSessionCost(data.inputCostUsd, { locale })
                : null
            }
          />
          <UsageStat
            label={t`Output tokens`}
            value={count(data.outputTokens)}
            meta={
              !allIncluded && data.outputCostUsd != null
                ? formatSessionCost(data.outputCostUsd, { locale })
                : null
            }
          />
          <UsageStat
            label={t`Cache (read / write)`}
            value={`${count(data.cacheReadTokens)} / ${count(data.cacheWriteTokens)}`}
            meta={cacheCostMeta}
          />
          <UsageStat label={t`Reasoning tokens`} value={count(data.reasoningTokens)} />
          <UsageStat
            label={t`Total tokens`}
            value={`${count(data.totalTokens)}${data.tokensPartial ? "+" : ""}`}
          />
          <UsageStat label={t`Model calls`} value={count(data.modelCalls)} />
          <UsageStat
            label={t`Messages`}
            value={t`${count(data.userMessages)} user, ${count(data.assistantMessages)} bot`}
          />
          <UsageStat
            label={t`Context limit`}
            value={data.contextWindow !== null ? count(data.contextWindow) : "—"}
          />
          <UsageStat
            label={t`Session started`}
            value={dateFmt.format(new Date(data.sessionStartedAt))}
          />
          <UsageStat
            label={t`Last activity`}
            value={data.lastActivityAt ? dateFmt.format(new Date(data.lastActivityAt)) : "—"}
          />
        </dl>

        {data.models.length > 1 ? (
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <div className="text-label text-muted-foreground">
              <Trans>By model</Trans>
            </div>
            <ul className="space-y-1 text-body-sm tabular-nums">
              {data.models.map((entry: SessionUsage["models"][number]) => (
                <li
                  key={`${entry.provider}:${entry.model}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="min-w-0 truncate text-foreground">
                    {entry.modelLabel ?? entry.model}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {formatCompactTokens(entry.totalTokens)}
                    {entry.costUsd !== null ? (
                      <span className="ms-2">
                        {formatSessionCost(entry.costUsd, { compact: true, locale })}
                      </span>
                    ) : entry.includedCalls > 0 ? (
                      <span className="ms-2">
                        <Trans>In plan</Trans>
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {data.pricing || data.costEstimated || data.unpricedCalls > 0 || data.includedCalls > 0 ? (
          <div className="space-y-0.5 border-t border-border pt-2 text-caption text-muted-foreground tabular-nums">
            {data.pricing ? (
              <div className="flex flex-wrap gap-x-2">
                <span>{formatRatePerMillion(data.pricing.inputPerMillion, locale)}/1M in</span>
                <span>{formatRatePerMillion(data.pricing.outputPerMillion, locale)}/1M out</span>
                {data.pricing.cacheReadPerMillion > 0 ? (
                  <span>
                    {formatRatePerMillion(data.pricing.cacheReadPerMillion, locale)}/1M cache
                  </span>
                ) : null}
              </div>
            ) : null}
            {data.includedCalls > 0 ? (
              <div>
                {data.includedCostUsd > 0 ? (
                  <Trans>
                    Subscription calls are not counted. At list price they would be{" "}
                    {includedCostText}.
                  </Trans>
                ) : (
                  <Trans>Subscription calls are not counted.</Trans>
                )}
              </div>
            ) : null}
            {data.costEstimated ? (
              <div>
                <Trans>Cost estimated from model pricing.</Trans>
              </div>
            ) : null}
            {data.unpricedCalls > 0 ? (
              <div>
                <Trans>Some calls had no pricing.</Trans>
              </div>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function MobileSessionUsageRow({
  botId,
  modelSignature,
  rowClassName,
}: {
  botId: string;
  modelSignature?: string;
  rowClassName: string;
}) {
  return (
    <SessionUsagePopover
      botId={botId}
      modelSignature={modelSignature}
      side="bottom"
      align="end"
      trigger={({ data, tokensText, costText }) => (
        <button type="button" className={rowClassName}>
          <ContextRing percent={data.contextPercent} />
          <span>Session usage</span>
          <span className="ms-auto text-body-sm text-muted-foreground tabular-nums">
            {tokensText}
            {costText ? <span className="ms-2">{costText}</span> : null}
          </span>
        </button>
      )}
    />
  );
}
