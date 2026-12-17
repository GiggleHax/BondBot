import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { DesktopSetup } from "@rakazo/contracts";
import { bestEffort, getLogger } from "@rakazo/logging";
import {
  normalizeServerUrl,
  parseStoredServers,
  parseStoredSetup,
  resolveStartupTarget,
  SETUP_FILE_NAME,
  serializeSetup,
} from "./setup-config.js";

const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const O_NONBLOCK = constants.O_NONBLOCK ?? 0;
const MAX_SETUP_BYTES = 64 * 1024;

export function setupFilePath(userDataDir: string): string {
  return path.join(userDataDir, SETUP_FILE_NAME);
}

/** Returns null when setup has not run yet, or when the saved file is unusable. */
export async function readSetup(
  userDataDir: string,
  persistentDir?: string | null,
): Promise<DesktopSetup | null> {
  const raw = await readWithPersistentFallback(
    setupFilePath(userDataDir),
    persistentDir ? setupFilePath(persistentDir) : null,
    MAX_SETUP_BYTES,
    userDataDir,
  );
  if (raw === null) return null;
  return parseStoredSetup(raw);
}

/** The current setup and the servers saved besides it; none when the file is missing or unusable. */
export async function readSavedSetup(
  userDataDir: string,
  persistentDir?: string | null,
): Promise<{ setup: DesktopSetup | null; servers: DesktopSetup[] }> {
  const raw = await readWithPersistentFallback(
    setupFilePath(userDataDir),
    persistentDir ? setupFilePath(persistentDir) : null,
    MAX_SETUP_BYTES,
    userDataDir,
  );
  if (raw === null) return { setup: null, servers: [] };
  return { setup: parseStoredSetup(raw), servers: parseStoredServers(raw) };
}

/** The startup target for what is saved here, readable or not. */
export async function savedStartupTarget(
  userDataDir: string,
  input: Omit<Parameters<typeof resolveStartupTarget>[0], "hasSetupFile">,
) {
  return resolveStartupTarget({ ...input, hasSetupFile: await hasSavedSetup(userDataDir) });
}

/**
 * Whether something is saved where the setup goes, readable or not. Only nothing there means a
 * first launch; any other failure to look counts as saved, so it is not mistaken for one.
 */
async function hasSavedSetup(userDataDir: string): Promise<boolean> {
  try {
    await lstat(setupFilePath(userDataDir));
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** Reads a bounded regular file without accepting a final symlink. */
export async function readPrivateFile(file: string, maxBytes: number): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink()) return null;
    handle = await open(file, constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const after = await handle.stat();
    if (!after.isFile() || before.dev !== after.dev || before.ino !== after.ino) return null;

    if (after.size > maxBytes) return null;
    const buffer = Buffer.alloc(after.size + 1);
    let offset = 0;
    while (offset < buffer.byteLength) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.byteLength - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return offset !== after.size ? null : buffer.subarray(0, offset).toString("utf8");
  } catch {
    return null;
  } finally {
    await bestEffort("close private file handle", handle?.close());
  }
}

/**
 * Reads `primary` when present; if missing (e.g. fresh install or wiped `userData`),
 * falls back to `backup` and mirrors it back into `primary` on best-effort basis.
 */
async function readWithPersistentFallback(
  primary: string,
  backup: string | null,
  maxBytes: number,
  primaryDir: string,
): Promise<string | null> {
  const raw = await readPrivateFile(primary, maxBytes);
  if (raw !== null || !backup || backup === primary) return raw;
  // Never overwrite an existing (e.g. corrupt) primary file with the backup.
  try {
    await lstat(primary);
    return null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  const fallback = await readPrivateFile(backup, maxBytes);
  if (fallback === null) return null;
  try {
    await mkdir(primaryDir, { recursive: true });
    await writePrivateFile(primary, fallback);
  } catch {
    // Best-effort restore into userData; caller still receives the backup contents.
  }
  return fallback;
}

export async function removeSavedServer(
  userDataDir: string,
  current: DesktopSetup,
  servers: readonly DesktopSetup[],
  serverUrl: string,
  persistentDir?: string | null,
): Promise<DesktopSetup[] | null> {
  const key = (url: string) => normalizeServerUrl(url) ?? url;
  if (key(current.serverUrl) === serverUrl) return null;
  const remaining = servers.filter((server) => key(server.serverUrl) !== serverUrl);
  if (remaining.length === servers.length) return null;
  return writeSetup(userDataDir, current, remaining, persistentDir);
}

/** Saves the setup with as many of `servers` as fit in what a read accepts; returns those. */
export async function writeSetup(
  userDataDir: string,
  setup: DesktopSetup,
  servers: readonly DesktopSetup[],
  persistentDir?: string | null,
): Promise<DesktopSetup[]> {
  let kept = [...servers];
  let contents = serializeSetup(setup, kept);
  while (kept.length > 0 && Buffer.byteLength(contents) > MAX_SETUP_BYTES) {
    kept = kept.slice(0, -1);
    contents = serializeSetup(setup, kept);
  }
  await mkdir(userDataDir, { recursive: true });
  await writePrivateFile(setupFilePath(userDataDir), contents);
  if (persistentDir && persistentDir !== userDataDir) {
    try {
      await mkdir(persistentDir, { recursive: true, mode: 0o700 });
      await writePrivateFile(setupFilePath(persistentDir), contents);
    } catch {
      // Persistent mirror is best-effort and must never fail primary setup persistence.
    }
  }
  return kept;
}

/**
 * Writes a file only its owner can read, atomically. Replacing the complete file
 * avoids following a malicious final symlink and leaves either the old or new
 * contents after an interrupted write.
 */
export async function writePrivateFile(destination: string, contents: string): Promise<void> {
  const temporary = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  let file: Awaited<ReturnType<typeof open>> | undefined;
  try {
    file = await open(temporary, "wx", 0o600);
    await file.writeFile(contents, "utf8");
    await file.sync();
    await file.close();
    file = undefined;
    await rename(temporary, destination);
  } finally {
    await bestEffort("close temp setup file", file?.close());
    await bestEffort("remove temp setup file", rm(temporary, { force: true }));
  }
}

/** The language the app window last reported, so the next launch starts in it before any page loads. */
const UI_LOCALE_FILE_NAME = "ui-locale.txt";

/** Null before the app window ever reported one; callers validate the tag. */
export async function readUiLocale(
  userDataDir: string,
  persistentDir?: string | null,
): Promise<string | null> {
  const raw = await readWithPersistentFallback(
    path.join(userDataDir, UI_LOCALE_FILE_NAME),
    persistentDir ? path.join(persistentDir, UI_LOCALE_FILE_NAME) : null,
    64,
    userDataDir,
  );
  return raw?.trim() || null;
}

export async function writeUiLocale(
  userDataDir: string,
  locale: string,
  persistentDir?: string | null,
): Promise<void> {
  const contents = `${locale}\n`;
  await mkdir(userDataDir, { recursive: true });
  await writePrivateFile(path.join(userDataDir, UI_LOCALE_FILE_NAME), contents);
  if (persistentDir && persistentDir !== userDataDir) {
    try {
      await mkdir(persistentDir, { recursive: true, mode: 0o700 });
      await writePrivateFile(path.join(persistentDir, UI_LOCALE_FILE_NAME), contents);
    } catch {
      // Persistent mirror is best-effort.
    }
  }
}

export type DesktopAppearancePreference = "system" | "light" | "dark";

export function isDesktopAppearancePreference(
  value: unknown,
): value is DesktopAppearancePreference {
  return value === "system" || value === "light" || value === "dark";
}

/** Appearance preferences keyed by server origin so instances keep independent native frames. */
const UI_APPEARANCE_FILE_NAME = "ui-appearances.json";
const MAX_UI_APPEARANCE_BYTES = 16 * 1024;

type UiAppearancesLoad = {
  appearances: Record<string, DesktopAppearancePreference>;
  corruptError?: unknown;
};

/** Load per-server appearance preferences and flag unreadable files so saves do not erase them. */
export async function loadUiAppearances(userDataDir: string): Promise<UiAppearancesLoad> {
  const file = path.join(userDataDir, UI_APPEARANCE_FILE_NAME);
  const raw = await readPrivateFile(file, MAX_UI_APPEARANCE_BYTES);
  if (raw === null) {
    try {
      await lstat(file);
      const corruptError = new Error("Unreadable or oversized ui-appearances.json");
      getLogger().warn(corruptError.message);
      return { appearances: {}, corruptError };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        return { appearances: {} };
      }
      getLogger().warn("Failed to inspect ui-appearances.json", { error });
      return { appearances: {}, corruptError: error };
    }
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      const corruptError = new Error("Invalid ui-appearances.json: expected a JSON object");
      getLogger().warn(corruptError.message);
      return { appearances: {}, corruptError };
    }
    const appearances: Record<string, DesktopAppearancePreference> = {};
    for (const [origin, value] of Object.entries(parsed)) {
      if (isDesktopAppearancePreference(value)) {
        appearances[origin] = value;
      }
    }
    return { appearances };
  } catch (error) {
    getLogger().warn("Ignoring corrupt ui-appearances.json", { error });
    return { appearances: {}, corruptError: error };
  }
}

/** Server-origin map of previously reported appearance preferences; empty before first save. */
export async function readUiAppearances(
  userDataDir: string,
): Promise<Record<string, DesktopAppearancePreference>> {
  return (await loadUiAppearances(userDataDir)).appearances;
}

export async function writeUiAppearances(
  userDataDir: string,
  appearances: Readonly<Record<string, string>>,
): Promise<void> {
  await mkdir(userDataDir, { recursive: true });
  await writePrivateFile(
    path.join(userDataDir, UI_APPEARANCE_FILE_NAME),
    `${JSON.stringify(appearances)}\n`,
  );
}

/** Removes saved setup so the next launch runs first-run again. */
export async function clearSetup(
  userDataDir: string,
  persistentDir?: string | null,
): Promise<void> {
  await rm(setupFilePath(userDataDir), { force: true });
  if (persistentDir && persistentDir !== userDataDir) {
    await bestEffort(
      "remove persistent setup file",
      rm(setupFilePath(persistentDir), { force: true }),
    );
  }
}

/** Best-effort restore of setup.json after a failed save that already wrote disk. */
export async function rollbackSetupFile(
  userDataDir: string,
  previousSetup: DesktopSetup | null,
  savedServers: readonly DesktopSetup[],
  persistentDir?: string | null,
): Promise<void> {
  try {
    if (previousSetup !== null)
      await writeSetup(userDataDir, previousSetup, savedServers, persistentDir);
    else await clearSetup(userDataDir, persistentDir);
  } catch {
    // Disk rollback is best-effort; callers already restored in-memory state when possible.
  }
}
