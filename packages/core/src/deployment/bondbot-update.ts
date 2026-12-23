/** Public GitHub repository and branch that BondBot deployments track. */
export const BONDBOT_GITHUB_OWNER = "GiggleHax";
export const BONDBOT_GITHUB_REPO = "BondBot";
export const BONDBOT_GITHUB_BRANCH = "main";
export const BONDBOT_REPO_URL = `https://github.com/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}`;
export const BONDBOT_GIT_URL = `${BONDBOT_REPO_URL}.git`;
export const BONDBOT_APP_IMAGE_REPOSITORY = `${BONDBOT_GITHUB_OWNER.toLowerCase()}/${BONDBOT_GITHUB_REPO.toLowerCase()}/app`;

/** Upstream Rakazo repository and the base commit/version BondBot is currently synced to. Update both when merging upstream Rakazo. */
export const RAKAZO_GITHUB_OWNER = "elie222";
export const RAKAZO_GITHUB_REPO = "rakazo";
export const RAKAZO_GITHUB_BRANCH = "main";
export const RAKAZO_REPO_URL = `https://github.com/${RAKAZO_GITHUB_OWNER}/${RAKAZO_GITHUB_REPO}`;
export const RAKAZO_BASE_COMMIT = "5983b009d17b377a0b4979a10c5472637abb0740";
export const RAKAZO_BASE_VERSION = "0.32.0";
/** Upstream moves fast, so only a few weeks of unmerged work is worth telling the admin about. */
export const RAKAZO_SIGNIFICANT_AHEAD_COMMITS = 1000;

const VERSION_EXPORT = /BONDBOT(?:_API)?_VERSION\s*=\s*["']([^"']+)["']/;
const SEMVER_PARTS = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/;
const CHANGELOG_HEADING = /^##\s+([^\n]+)$/m;

/** Normalize a `vX.Y.Z` or `X.Y.Z` semver string, returning null when invalid. */
export function normalizeSemverTag(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !SEMVER_PARTS.test(trimmed)) return null;
  return trimmed.replace(/^v/i, "");
}

/** GitHub compare URL from BondBot's Rakazo base commit to upstream main. */
export function rakazoCompareUrl(
  baseCommit = RAKAZO_BASE_COMMIT,
  branch = RAKAZO_GITHUB_BRANCH,
): string {
  return `${RAKAZO_REPO_URL}/compare/${baseCommit}...${branch}`;
}

/** Whether upstream Rakazo has moved significantly ahead of BondBot's synced base. */
export function isRakazoUpdateSignificant(input: { aheadBy: number }): boolean {
  return input.aheadBy >= RAKAZO_SIGNIFICANT_AHEAD_COMMITS;
}

/** Extract `BONDBOT_VERSION` or `BONDBOT_API_VERSION` from a version module source string. */
export function parseBondbotVersionFile(source: string): string | null {
  const match = VERSION_EXPORT.exec(source);
  return normalizeSemverTag(match?.[1]);
}

/** Compare two semantic versions (`major.minor.patch[-pre]`); returns -1, 0, or 1. */
export function compareBondbotSemver(left: string, right: string): number {
  const a = parseSemverTuple(left);
  const b = parseSemverTuple(right);
  if (!a || !b) return left.localeCompare(right);
  for (let i = 0; i < 3; i += 1) {
    if (a.nums[i]! > b.nums[i]!) return 1;
    if (a.nums[i]! < b.nums[i]!) return -1;
  }
  if (!a.pre && !b.pre) return 0;
  if (!a.pre) return 1;
  if (!b.pre) return -1;
  return a.pre.localeCompare(b.pre);
}

function parseSemverTuple(
  raw: string,
): { nums: [number, number, number]; pre: string | null } | null {
  const match = SEMVER_PARTS.exec(raw.trim());
  if (!match) return null;
  return {
    nums: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ?? null,
  };
}

/** Determine whether remote versions on GitHub are newer than the currently running build. */
export function isBondbotVersionNewer(input: {
  currentUiVersion: string;
  currentApiVersion: string;
  latestUiVersion: string | null;
  latestApiVersion: string | null;
}): boolean {
  if (
    input.latestUiVersion &&
    compareBondbotSemver(input.latestUiVersion, input.currentUiVersion) > 0
  ) {
    return true;
  }
  if (
    input.latestApiVersion &&
    compareBondbotSemver(input.latestApiVersion, input.currentApiVersion) > 0
  ) {
    return true;
  }
  return false;
}

/** Extract concise release notes for the matching or latest version section in CHANGELOG-BONDBOT.md. */
export function extractLatestChangelogNotes(
  markdown: string,
  version?: string | null,
): string | null {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(new RegExp(CHANGELOG_HEADING.source, "gm"))];
  if (matches.length === 0) return null;

  const cleanVersion = version?.trim().replace(/^v/i, "");
  const versionPattern = cleanVersion
    ? new RegExp(`(?:^|[^0-9.])v?${cleanVersion.replace(/\./g, "\\.")}(?:$|[^0-9.])`)
    : null;
  const targetMatch =
    (versionPattern
      ? matches.find(
          (m) => versionPattern.test(m[1] ?? "") && !/^deployed\s+to\b/i.test(m[1] ?? ""),
        )
      : undefined) ?? matches[matches.length - 1];
  if (!targetMatch || targetMatch.index === undefined) return null;

  const afterHeader = normalized.indexOf("\n", targetMatch.index);
  if (afterHeader < 0) return null;
  const nextIndex =
    matches.find((m) => (m.index ?? -1) > targetMatch.index!)?.index ?? normalized.length;
  const body = normalized.slice(afterHeader + 1, nextIndex).trim();
  if (!body) return null;
  return body.length > 1500 ? `${body.slice(0, 1497)}...` : body;
}

export interface BondbotChangelogRelease {
  version: string;
  items: string[];
}

const RELEASE_HEADING_VERSION = /^v?(\d+\.\d+\.\d+)\b/;

/** Extract concise bullet items from a changelog section body. */
export function parseChangelogBullets(body: string): string[] {
  const normalized = body.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const bullets: string[] = [];
  const paragraphs: string[] = [];
  let activeBullet: string | null = null;

  for (const rawLine of normalized.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (activeBullet) {
        bullets.push(activeBullet);
        activeBullet = null;
      }
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) continue;

    const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (activeBullet) bullets.push(activeBullet);
      activeBullet = bulletMatch[1]!.trim();
      continue;
    }

    if (activeBullet) {
      activeBullet = `${activeBullet} ${trimmed}`;
    } else {
      paragraphs.push(trimmed);
    }
  }
  if (activeBullet) bullets.push(activeBullet);
  return bullets.length > 0 ? bullets : paragraphs;
}

/** Parse versioned release sections from `docs/bondbot/CHANGELOG-BONDBOT.md` (newest first). */
export function parseBondbotChangelog(markdown: string, limit = 20): BondbotChangelogRelease[] {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(new RegExp(CHANGELOG_HEADING.source, "gm"))];
  if (matches.length === 0) return [];

  const releases: BondbotChangelogRelease[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]!;
    if (match.index === undefined) continue;
    const headingText = (match[1] ?? "").trim();
    if (/^(?:unreleased|server-side|deployed\s+to)\b/i.test(headingText)) continue;

    const versionMatch = RELEASE_HEADING_VERSION.exec(headingText);
    const version = versionMatch?.[1];
    if (!version || seen.has(version)) continue;

    const afterHeader = normalized.indexOf("\n", match.index);
    const bodyStart = afterHeader < 0 ? normalized.length : afterHeader + 1;
    const bodyEnd = matches[i + 1]?.index ?? normalized.length;
    const body = normalized.slice(bodyStart, bodyEnd).trim();
    const items = parseChangelogBullets(body);

    if (items.length === 0) {
      const title = headingText
        .replace(/^v?\d+\.\d+\.\d+(?:\s*\/\s*\d+\.\d+\.\d+)?(?:\s*\([^)]*\))?\s*/, "")
        .trim();
      items.push(title || "Bug fixes and improvements.");
    }

    seen.add(version);
    releases.push({ version, items });
    if (releases.length >= limit) break;
  }

  return releases;
}

/**
 * Select releases applied between `previousVersion` (exclusive) and `currentVersion` (inclusive),
 * sorted newest first. Falls back to the current release or a generic entry if none match.
 */
export function selectBondbotReleasesAfter(
  releases: readonly BondbotChangelogRelease[],
  previousVersion: string | null | undefined,
  currentVersion: string,
): BondbotChangelogRelease[] {
  const current = normalizeSemverTag(currentVersion) ?? currentVersion.replace(/^v/i, "");
  const previous = normalizeSemverTag(previousVersion);

  const matched = releases
    .filter((release) => {
      const version = normalizeSemverTag(release.version);
      if (!version) return false;
      if (compareBondbotSemver(version, current) > 0) return false;
      if (previous) return compareBondbotSemver(version, previous) > 0;
      return compareBondbotSemver(version, current) === 0;
    })
    .sort((a, b) => compareBondbotSemver(b.version, a.version));

  if (matched.length > 0) return matched;
  return [{ version: current, items: ["Bug fixes and improvements."] }];
}
