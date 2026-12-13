import type { ProcessEvent, SandboxRuntimeStatus, SandboxStopDetail } from "@rakazo/adapter-kit";

export function takeProcessLines(buffer: string): { events: ProcessEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: ProcessEvent[] = [];
  for (const line of lines) {
    const event = parseProcessLine(line);
    if (event) events.push(event);
  }
  return { events, rest };
}

function parseProcessLine(line: string): ProcessEvent | undefined {
  const trimmed = line.trim();
  if (!trimmed) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { type: "stderr", data: `${trimmed}\n` };
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  const record = parsed as { type?: unknown; data?: unknown; code?: unknown };
  if (record.type === "stdout" && typeof record.data === "string") {
    return { type: "stdout", data: record.data };
  }
  if (record.type === "stderr" && typeof record.data === "string") {
    return { type: "stderr", data: record.data };
  }
  if (record.type === "exit" && typeof record.code === "number" && Number.isFinite(record.code)) {
    return { type: "exit", code: record.code };
  }
  return undefined;
}

export function normalizeIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function parseStopDetail(
  raw:
    | { finishedAt?: unknown; exitCode?: unknown; oomKilled?: unknown; error?: unknown }
    | undefined,
): SandboxStopDetail | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const finishedAt = normalizeIsoTimestamp(raw.finishedAt);
  const exitCode = typeof raw.exitCode === "number" ? raw.exitCode : undefined;
  const oomKilled = raw.oomKilled === true ? true : undefined;
  const error = typeof raw.error === "string" && raw.error ? raw.error : undefined;
  if (!finishedAt && exitCode === undefined && !oomKilled && !error) return undefined;
  return {
    ...(finishedAt ? { finishedAt } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(oomKilled ? { oomKilled } : {}),
    ...(error ? { error } : {}),
  };
}

export function parseRuntimeStatus(body: {
  running?: boolean;
  startedAt?: unknown;
  finishedAt?: unknown;
  exitCode?: unknown;
  oomKilled?: unknown;
  error?: unknown;
}): SandboxRuntimeStatus {
  const startedAt = normalizeIsoTimestamp(body.startedAt);
  const finishedAt = normalizeIsoTimestamp(body.finishedAt);
  return {
    running: body.running === true,
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(typeof body.exitCode === "number" ? { exitCode: body.exitCode } : {}),
    ...(body.oomKilled === true ? { oomKilled: true } : {}),
    ...(typeof body.error === "string" && body.error ? { error: body.error } : {}),
  };
}
