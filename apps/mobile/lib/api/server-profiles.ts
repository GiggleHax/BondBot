import { currentApiBase } from "./api";
import { saveApiBase } from "./api-server";
import type { EndpointResult } from "./endpoint";
import { defaultApiBase, displaySavedServer, normalizeApiBase } from "./endpoint";
import { savedServers } from "./saved-servers";
import { serverHeaders } from "./server-headers";
import { loadServerSession, parkedAccounts } from "./server-sessions";
import { loadSessionToken } from "./session";

export type ServerProfile = {
  apiBase: string;
  displayName: string;
  headers: Record<string, string>;
  isCurrent: boolean;
  isDefault: boolean;
  hasSavedSession: boolean;
};

/**
 * Resolves any saved per-origin headers for a server URL so editing or re-entering a known server
 * preserves its access headers instead of wiping them.
 */
export function savedHeadersForOrigin(rawUrl: string): Record<string, string> {
  const parsed = normalizeApiBase(rawUrl, { upgradePublicHttp: true });
  if (!parsed.ok) return {};
  const active = serverHeaders(parsed.url);
  if (Object.keys(active).length > 0) return active;
  const match = savedServers().find((entry) => entry.apiBase === parsed.url);
  return match ? match.headers : {};
}

/**
 * Lists the active server and every quick-switchable saved server (plus the default server when on
 * a custom server), annotated with per-origin saved session & header status.
 */
export async function loadServerProfiles(): Promise<ServerProfile[]> {
  const current = currentApiBase();
  const defaultBase = defaultApiBase();
  const activeToken = await loadSessionToken();
  const seen = new Set<string>([current]);

  const profiles: ServerProfile[] = [
    {
      apiBase: current,
      displayName: displaySavedServer(current),
      headers: savedHeadersForOrigin(current),
      isCurrent: true,
      isDefault: current === defaultBase,
      hasSavedSession: Boolean(activeToken),
    },
  ];

  const others: Array<{ apiBase: string; headers: Record<string, string> }> = [];
  for (const entry of savedServers()) {
    if (seen.has(entry.apiBase)) continue;
    seen.add(entry.apiBase);
    others.push({ apiBase: entry.apiBase, headers: entry.headers });
  }
  if (!seen.has(defaultBase)) {
    others.push({ apiBase: defaultBase, headers: {} });
  }

  const accountsByServer = new Map<string, string[]>();
  for (const account of parkedAccounts()) {
    const userIds = accountsByServer.get(account.apiBase) ?? [];
    userIds.push(account.userId);
    accountsByServer.set(account.apiBase, userIds);
  }

  const sessionChecks = await Promise.all(
    others.map(async (entry) => {
      const parked = await loadServerSession(entry.apiBase);
      if (parked.ok && parked.value?.token) return true;
      for (const userId of accountsByServer.get(entry.apiBase) ?? []) {
        const accountSession = await loadServerSession(entry.apiBase, userId);
        if (accountSession.ok && accountSession.value?.token) return true;
      }
      return false;
    }),
  );

  others.forEach((entry, index) => {
    profiles.push({
      apiBase: entry.apiBase,
      displayName: displaySavedServer(entry.apiBase),
      headers: entry.headers,
      isCurrent: false,
      isDefault: entry.apiBase === defaultBase,
      hasSavedSession: sessionChecks[index] ?? false,
    });
  });

  return profiles;
}

/**
 * Switches to a saved server profile while parking the outgoing server's session & headers keyed
 * by its origin and restoring any saved session & headers for the target origin.
 */
export function quickSwitchServerProfile(
  profile: Pick<ServerProfile, "apiBase" | "headers">,
): Promise<EndpointResult> {
  return saveApiBase(profile.apiBase, profile.headers);
}
