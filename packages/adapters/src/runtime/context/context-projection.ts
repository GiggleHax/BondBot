import { createHash, randomBytes } from "node:crypto";
import type { Api, Message, Model } from "@earendil-works/pi-ai";
import type { AdapterContext, AgentRunRequest } from "@rakazo/adapter-kit";
import { providerContextPrefix } from "./context-selection.js";

const accountSalt = randomBytes(32);
const MAX_PROJECTIONS = 512;
const projections = new Map<string, ContextProjectionEntry[]>();

export interface ContextProjectionEntry {
  hash: string;
  catalogIds?: string[];
}

export function contextAccountScope(
  request: AgentRunRequest,
  context: Partial<AdapterContext> | undefined,
  credentialScope: string | undefined,
): string {
  return createHash("sha256")
    .update(accountSalt)
    .update(
      JSON.stringify([
        context?.spaceId,
        context?.userId,
        request.botId,
        request.threadId,
        request.model.provider,
        request.model.baseUrl,
        request.model.apiKey,
        credentialScope,
        request.model.oauth?.credential,
      ]),
    )
    .digest("hex");
}

function connectionIdentity(model: Model<Api>): string {
  return JSON.stringify([
    model.provider,
    model.baseUrl,
    Object.entries(model.headers ?? {}).sort(([left], [right]) => left.localeCompare(right)),
  ]);
}

export function contextConnectionId(model: Model<Api>): string {
  return createHash("sha256").update(connectionIdentity(model)).digest("hex");
}

export function contextProjectionScope(accountScope: string, model: Model<Api>): string {
  return createHash("sha256")
    .update(JSON.stringify([accountScope, connectionIdentity(model), model.id]))
    .digest("hex");
}

export function contextMessageHash(message: Message): string {
  return createHash("sha256")
    .update(JSON.stringify(providerContextPrefix("", [], [message])))
    .digest("hex");
}

export function rememberContextProjection(scope: string, entries: ContextProjectionEntry[]): void {
  projections.delete(scope);
  projections.set(scope, entries);
  while (projections.size > MAX_PROJECTIONS) projections.delete(projections.keys().next().value!);
}

/** Match a prior provider prefix without retaining the contents of any conversation. */
export function projectContext(
  scope: string,
  messages: Message[],
  navigation: (ids: string[]) => Message | undefined,
): { messages: Message[]; catalogIds: string[]; navigation?: Message } | undefined {
  const prior = projections.get(scope);
  if (!prior) return;
  rememberContextProjection(scope, prior);
  const result: Message[] = [];
  let latestMatchedIndex = -1;
  let catalogIds: string[] = [];
  let catalogMessage: Message | undefined;
  const indexesByHash = new Map<string, number[]>();
  for (const [index, message] of messages.entries()) {
    const hash = contextMessageHash(message);
    const indexes = indexesByHash.get(hash) ?? [];
    indexes.push(index);
    indexesByHash.set(hash, indexes);
  }
  for (const entry of prior) {
    if (entry.catalogIds) {
      const rebuilt = navigation(entry.catalogIds);
      if (!rebuilt || contextMessageHash(rebuilt) !== entry.hash) return;
      result.push(rebuilt);
      catalogIds = entry.catalogIds;
      catalogMessage = rebuilt;
    } else {
      const index = indexesByHash.get(entry.hash)?.shift();
      if (index === undefined) return;
      result.push(messages[index]!);
      latestMatchedIndex = Math.max(latestMatchedIndex, index);
    }
  }
  result.push(...messages.slice(latestMatchedIndex + 1));
  return { messages: result, catalogIds, navigation: catalogMessage };
}
