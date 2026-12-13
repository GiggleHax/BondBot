import { ClientError } from "@rakazo/core";

export class ArtifactListCursorError extends ClientError {
  constructor() {
    super("BAD_REQUEST", "Invalid artifact cursor");
    this.name = "ArtifactListCursorError";
  }
}

type ArtifactListCursor = {
  createdAt: string;
  id: string;
  botId: string | null;
  madeByBots: boolean;
  // Freezes the version set for this page sequence.
  asOf: string;
};

const ARTIFACT_LIST_CURSOR_PREFIX = "v1.";

export function encodeArtifactListCursor(cursor: ArtifactListCursor): string {
  return (
    ARTIFACT_LIST_CURSOR_PREFIX + Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url")
  );
}

export function decodeArtifactListCursor(value: string): ArtifactListCursor {
  if (!value.startsWith(ARTIFACT_LIST_CURSOR_PREFIX)) throw new ArtifactListCursorError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(value.slice(ARTIFACT_LIST_CURSOR_PREFIX.length), "base64url").toString("utf8"),
    );
  } catch {
    throw new ArtifactListCursorError();
  }
  if (typeof parsed !== "object" || parsed === null) throw new ArtifactListCursorError();
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.createdAt !== "string" ||
    typeof record.id !== "string" ||
    !record.id ||
    record.id.includes("\u0000") ||
    typeof record.asOf !== "string"
  ) {
    throw new ArtifactListCursorError();
  }
  const botId = cursorBotId(record.botId);
  const madeByBots = record.madeByBots ?? false;
  if (typeof madeByBots !== "boolean") throw new ArtifactListCursorError();
  const createdAt = new Date(record.createdAt);
  const asOf = new Date(record.asOf);
  if (Number.isNaN(createdAt.getTime()) || Number.isNaN(asOf.getTime())) {
    throw new ArtifactListCursorError();
  }
  return {
    createdAt: createdAt.toISOString(),
    id: record.id,
    botId,
    madeByBots,
    asOf: asOf.toISOString(),
  };
}

function cursorBotId(value: unknown): string | null {
  if (value === null || (typeof value === "string" && !value.includes("\u0000"))) return value;
  throw new ArtifactListCursorError();
}
