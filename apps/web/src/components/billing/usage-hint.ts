import { useLingui } from "@lingui/react/macro";
import { modelCreditsUsd, planUsagePercent } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";
import { useBilling } from "./SubscriptionGate";

export const PLAN_LIMITS_INPUT = { includeUnavailable: true } as const;

/** Shared by the account menu and Settings > Usage; the server caches provider reads. */
export function usePlanUsage() {
  const queries = useSpaceQueries();
  const { status } = useBilling();
  const { data } = useQuery({
    ...queries.usage.limits.queryOptions({ input: PLAN_LIMITS_INPUT }),
    staleTime: 60_000,
  });
  const plans = data ?? [];
  const planUsage = status?.planUsage;
  // A monthly plan shows how much of it is used; dollars stay for balances without one.
  return {
    plans,
    planUsage,
    planEnding: status?.cancelAtPeriodEnd === true,
    creditsUsd: planUsage ? null : modelCreditsUsd(status),
    media: status?.media,
  };
}

function useFormatUsd() {
  const { i18n } = useLingui();
  return (value: number) =>
    new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "USD" }).format(value);
}

/** What the account menu shows beside Usage, or null when there is nothing to watch. */
export function useUsageHint(): string | null {
  const { t } = useLingui();
  const { plans, planUsage, creditsUsd } = usePlanUsage();
  const usd = useFormatUsd();
  if (planUsage) return t`${Math.round(planUsage.usedPercent)}% used`;
  const used = planUsagePercent(plans);
  if (used !== null) return t`${Math.round(Math.max(0, 100 - used))}% left`;
  if (creditsUsd !== null) return t`${usd(creditsUsd)} left`;
  return null;
}
