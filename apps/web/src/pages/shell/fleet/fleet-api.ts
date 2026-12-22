import type { FleetInboxItem } from "@rakazo/contracts";
import { recheckSessionOnUnauthorized, withSpaceHeaders } from "../../../lib/query/rpc";

export type FleetBotStatus = "working" | "needs_you" | "vpn_alert" | "idle" | "error";

export type FleetBotSummary = {
  botId: string;
  name: string;
  spaceId: string;
  spaceName?: string;
  color?: string;
  status: FleetBotStatus;
  rawStatus?: string;
  activeToolStep?: string | null;
  model?: string | null;
  vpnCountryCode?: string | null;
  vpnCountryName?: string | null;
  vpnExitIp?: string | null;
  vpnOpsecStatus?: "verified" | "warning" | "alert" | "off" | string | null;
  vpnAlert?: string | null;
  unreadCount: number;
  todayCostUsd: number;
  needsYouCount: number;
  computerState?: string | null;
};

export type FleetOverview = {
  runningCount: number;
  needsYouCount: number;
  vpnAlertCount: number;
  todayCostUsd: number;
  bots: FleetBotSummary[];
  updatedAt: string;
};

export type CompiledSkill = {
  id: string;
  botId: string;
  name: string;
  description: string;
  script: string;
  fallbackPrompt?: string;
  lastRunMs?: number | null;
  lastRunStatus?: "zero_token_ok" | "self_healed" | "failed" | null;
  runCount: number;
  healedCount: number;
  updatedAt: string;
};

export type CompiledSkillRunResult = {
  skillId: string;
  status: "zero_token_ok" | "self_healed" | "failed";
  durationMs: number;
  tokensUsed: number;
  output?: string;
  healedReason?: string;
  error?: string;
};

export type CreateCompiledSkillInput = {
  botId: string;
  name: string;
  description: string;
  script: string;
  fallbackPrompt?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeBotStatus(raw: Record<string, unknown>): FleetBotStatus {
  const status = asString(raw.runStatus || raw.status).toLowerCase();
  const vpnState = asString(raw.vpnState).toLowerCase();
  const vpnAlert = Boolean(
    raw.vpnAlert ||
      raw.vpnBroken ||
      status === "vpn_alert" ||
      vpnState === "blocked" ||
      vpnState === "fallback",
  );
  const needsYou =
    asNumber(raw.pendingApprovalsCount ?? raw.needsYouCount, 0) > 0 ||
    status === "needs_you" ||
    status === "waiting_input" ||
    status === "waiting_takeover" ||
    status === "needs_attention";
  if (needsYou) return "needs_you";
  if (vpnAlert) return "vpn_alert";
  if (status === "working" || status === "running" || status === "queued" || status === "thinking")
    return "working";
  if (status === "error" || status === "failed") return "error";
  return "idle";
}

function normalizeBotSummary(raw: unknown): FleetBotSummary | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const botId = asString(rec.botId || rec.id);
  if (!botId) return null;
  const vpn = asRecord(rec.vpn);
  const unreadCount = asNumber(rec.unreadCount, rec.unread === true ? 1 : 0);
  const rawStatus = asString(rec.runStatus || rec.status);
  const needsYouCount = asNumber(
    rec.pendingApprovalsCount ?? rec.needsYouCount,
    rawStatus === "waiting_input" || rawStatus === "waiting_takeover" || rawStatus === "needs_you"
      ? 1
      : 0,
  );
  const vpnState = asString(rec.vpnState || vpn?.state);
  const vpnAlert =
    asString(rec.vpnAlert || vpn?.alert) ||
    (vpnState === "blocked"
      ? "VPN blocked"
      : vpnState === "fallback"
        ? "VPN fallback active"
        : null);
  return {
    botId,
    name: asString(rec.name, "Bot"),
    spaceId: asString(rec.spaceId, "default"),
    spaceName: asString(rec.spaceName) || undefined,
    color: asString(rec.color) || undefined,
    status: normalizeBotStatus(rec),
    rawStatus: rawStatus || undefined,
    activeToolStep: asString(rec.activeToolStep || rec.currentStep || rec.activity) || null,
    model: asString(rec.model || rec.modelId) || null,
    vpnCountryCode: asString(rec.vpnCountryCode || rec.vpnCountry || vpn?.countryCode) || null,
    vpnCountryName: asString(rec.vpnCountryName || vpn?.countryName || vpn?.country) || null,
    vpnExitIp: asString(rec.vpnExitIp || vpn?.exitIp || vpn?.ip) || null,
    vpnOpsecStatus:
      asString(rec.vpnOpsecStatus || vpn?.opsecStatus || vpn?.status) ||
      (vpnState === "vpn" ? "verified" : vpnState) ||
      null,
    vpnAlert,
    unreadCount,
    todayCostUsd: asNumber(rec.todayCostUsd ?? rec.costTodayUsd ?? rec.todaySpendUsd, 0),
    needsYouCount,
    computerState: asString(rec.computerState) || null,
  };
}

export async function fetchFleetOverview(signal?: AbortSignal): Promise<FleetOverview | null> {
  const response = await fetch("/api/fleet/overview", {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders(),
    signal,
  });
  if (!response.ok) {
    recheckSessionOnUnauthorized(response.status);
    throw new Error(`Failed to load fleet overview (${response.status})`);
  }
  const payload = asRecord(await response.json());
  if (!payload) return null;
  const summary = asRecord(payload.summary);
  const rawBots = Array.isArray(payload.bots)
    ? payload.bots
    : Array.isArray(payload.items)
      ? payload.items
      : [];
  const bots = rawBots
    .map(normalizeBotSummary)
    .filter((entry): entry is FleetBotSummary => entry !== null);
  const runningCount = asNumber(
    summary?.workingCount ?? payload.runningCount ?? payload.workingCount,
    bots.filter((bot) => bot.status === "working").length,
  );
  const needsYouCount = asNumber(
    summary?.needsAttentionCount ?? payload.needsYouCount ?? payload.pendingApprovalsCount,
    bots.reduce((sum, bot) => sum + bot.needsYouCount, 0),
  );
  const vpnAlertCount = asNumber(
    summary?.vpnAlertsCount ?? payload.vpnAlertCount,
    bots.filter((bot) => bot.status === "vpn_alert" || Boolean(bot.vpnAlert)).length,
  );
  const todayCostUsd = asNumber(
    summary?.todayCostUsd ?? payload.todayCostUsd ?? payload.costTodayUsd ?? payload.todaySpendUsd,
    bots.reduce((sum, bot) => sum + bot.todayCostUsd, 0),
  );
  return {
    runningCount,
    needsYouCount,
    vpnAlertCount,
    todayCostUsd,
    bots,
    updatedAt: asString(payload.generatedAt || payload.updatedAt, new Date().toISOString()),
  };
}

/** What the person's bots are waiting on, across every space they are in. */
export async function fetchFleetInbox(signal?: AbortSignal): Promise<FleetInboxItem[]> {
  const response = await fetch("/api/fleet/inbox?secrets=1", {
    credentials: "include",
    headers: withSpaceHeaders(),
    signal,
  });
  if (!response.ok) {
    recheckSessionOnUnauthorized(response.status);
    throw new Error(`Failed to load what needs you (${response.status})`);
  }
  const { items } = (await response.json()) as { items: FleetInboxItem[] };
  return items;
}

export async function fetchComputerPreviewImage(
  botId: string,
  signal?: AbortSignal,
): Promise<
  { status: "ok"; imageUrl: string; revoke: boolean } | { status: "idle" } | { status: "error" }
> {
  const response = await fetch(`/api/fleet/computers/${encodeURIComponent(botId)}/preview`, {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders({ accept: "image/jpeg, image/png, application/json" }),
    signal,
  });
  if (response.status === 204) return { status: "idle" };
  if (!response.ok) {
    recheckSessionOnUnauthorized(response.status);
    return { status: "error" };
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const payload = asRecord(await response.json());
    const image = asString(payload?.image || payload?.dataUrl || payload?.url);
    return image ? { status: "ok", imageUrl: image, revoke: false } : { status: "idle" };
  }
  const blob = await response.blob();
  if (blob.size === 0) return { status: "idle" };
  return { status: "ok", imageUrl: URL.createObjectURL(blob), revoke: true };
}

export async function fetchCompiledSkills(
  botId: string,
  signal?: AbortSignal,
): Promise<CompiledSkill[]> {
  const response = await fetch(`/api/fleet/skills/compiled?botId=${encodeURIComponent(botId)}`, {
    method: "GET",
    credentials: "include",
    headers: withSpaceHeaders(),
    signal,
  });
  if (!response.ok) {
    recheckSessionOnUnauthorized(response.status);
    return [];
  }
  const payload = await response.json();
  const rec = asRecord(payload);
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(rec?.skills)
      ? rec.skills
      : Array.isArray(rec?.items)
        ? rec.items
        : [];
  const skills: CompiledSkill[] = [];
  for (const entry of rawList) {
    const item = asRecord(entry);
    if (!item) continue;
    const id = asString(item.id);
    if (!id) continue;
    const rawStatus = asString(item.lastRunStatus);
    const lastRunStatus =
      rawStatus === "zero_token_ok" || rawStatus === "ok"
        ? "zero_token_ok"
        : rawStatus === "self_healed" || rawStatus === "healing"
          ? "self_healed"
          : rawStatus === "failed"
            ? "failed"
            : null;
    skills.push({
      id,
      botId: asString(item.botId, botId),
      name: asString(item.name, "Compiled skill"),
      description: asString(item.description),
      script: asString(item.script || item.steps),
      fallbackPrompt: asString(item.fallbackPrompt) || undefined,
      lastRunMs: typeof item.lastRunMs === "number" ? item.lastRunMs : null,
      lastRunStatus,
      runCount: asNumber(item.runCount, 0),
      healedCount: asNumber(item.healedCount, 0),
      updatedAt: asString(item.updatedAt, new Date().toISOString()),
    });
  }
  return skills;
}

export async function createCompiledSkill(input: CreateCompiledSkillInput): Promise<CompiledSkill> {
  const response = await fetch("/api/fleet/skills/compiled", {
    method: "POST",
    credentials: "include",
    headers: withSpaceHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Failed to save compiled skill (${response.status})`);
  }
  const payload = asRecord(await response.json());
  const item = asRecord(payload?.skill) ?? payload;
  return {
    id: asString(item?.id, `skill-${Date.now()}`),
    botId: asString(item?.botId, input.botId),
    name: asString(item?.name, input.name),
    description: asString(item?.description, input.description),
    script: asString(item?.script, input.script),
    fallbackPrompt: asString(item?.fallbackPrompt, input.fallbackPrompt) || undefined,
    lastRunMs: typeof item?.lastRunMs === "number" ? item.lastRunMs : null,
    lastRunStatus: null,
    runCount: asNumber(item?.runCount, 0),
    healedCount: asNumber(item?.healedCount, 0),
    updatedAt: asString(item?.updatedAt, new Date().toISOString()),
  };
}

export async function runCompiledSkill(
  skillId: string,
  botId: string,
): Promise<CompiledSkillRunResult> {
  const startedAt = performance.now();
  const response = await fetch(`/api/fleet/skills/compiled/${encodeURIComponent(skillId)}/run`, {
    method: "POST",
    credentials: "include",
    headers: withSpaceHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ botId }),
  });
  const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    return {
      skillId,
      status: "failed",
      durationMs: elapsedMs,
      tokensUsed: 0,
      error: text || `Skill execution failed (${response.status})`,
    };
  }
  const payload = asRecord(await response.json().catch(() => ({})));
  const rawStatus = asString(payload?.status);
  const healingRunId = asString(payload?.healingRunId);
  const selfHealed = Boolean(payload?.selfHealed || rawStatus === "self_healed" || healingRunId);
  const failed = rawStatus === "failed" || (payload?.ok === false && !selfHealed);
  const stdout = asString(payload?.output || payload?.summary || payload?.stdout);
  const stderr = asString(payload?.error || payload?.stderr);
  return {
    skillId,
    status: selfHealed ? "self_healed" : failed ? "failed" : "zero_token_ok",
    durationMs: asNumber(payload?.durationMs, elapsedMs),
    tokensUsed: asNumber(payload?.tokensUsed, selfHealed ? 1 : 0),
    output: stdout || undefined,
    healedReason:
      asString(payload?.healedReason || payload?.fallbackReason) ||
      (healingRunId ? "Self-healing run triggered" : undefined),
    error: stderr || undefined,
  };
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0.00";
  if (amount < 0.01) return "<$0.01";
  return `$${amount.toFixed(2)}`;
}
