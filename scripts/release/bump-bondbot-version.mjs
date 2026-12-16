import { readFileSync, writeFileSync } from "node:fs";

const usage = 'Usage: npm run bondbot:bump -- <patch|minor|major> "Release title" "Release notes"';
const webPath = "apps/web/src/lib/bondbot-version.ts";
const desktopPath = "apps/desktop/package.json";
const apiPath = "packages/contracts/src/bondbot-version.ts";
const changelogPath = "docs/bondbot/CHANGELOG-BONDBOT.md";
const declarations = /^export const BONDBOT_VERSION = "([^"]+)";$/gm;
const manifestVersions = /^(\s*"version": ")([^"]+)(",?)$/gm;

function readVersion(path, pattern, group) {
  const text = readFileSync(path, "utf8");
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) throw new Error(`Expected exactly one version in ${path}.`);
  const version = matches[0][group];
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Expected a stable major.minor.patch version in ${path}, found ${version}.`);
  }
  return { text, version };
}

function bumpVersion(version, kind) {
  const [major, minor, patch] = version.split(".").map(Number);
  if (kind === "major") return `${major + 1}.0.0`;
  if (kind === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function bump(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const [kind, rawTitle, rawNotes] = args;
  const title = rawTitle?.trim();
  const notes = rawNotes?.trim();
  if (
    args.length !== 3 ||
    !["patch", "minor", "major"].includes(kind) ||
    !title ||
    !notes ||
    /[\r\n]/.test(title) ||
    /^##[ \t]/m.test(notes)
  ) {
    throw new Error(usage);
  }

  const web = readVersion(webPath, declarations, 1);
  const desktop = readVersion(desktopPath, manifestVersions, 2);
  const api = readVersion(apiPath, declarations, 1);
  if (web.version !== desktop.version) {
    throw new Error(`Web and desktop versions disagree: ${web.version} vs ${desktop.version}.`);
  }
  const appVersion = bumpVersion(web.version, kind);
  const apiVersion = bumpVersion(api.version, kind);
  const changelog = readFileSync(changelogPath, "utf8");
  const headings = [...changelog.matchAll(/^##[ \t]+(\S+)/gm)];
  if (!headings.length) throw new Error(`No release headings found in ${changelogPath}.`);
  if (headings.some((heading) => heading[1] === `v${appVersion}`)) {
    throw new Error(`Changelog already contains v${appVersion}.`);
  }
  const insertAt = headings[0].index;
  const date = new Date().toLocaleDateString("sv-SE");
  const entry = `## v${appVersion} / ${apiVersion} (${date})  ${title}\n\n${notes}\n\n`;
  const updates = [
    [webPath, web.text.replace(declarations, `export const BONDBOT_VERSION = "${appVersion}";`)],
    [
      desktopPath,
      desktop.text.replace(
        manifestVersions,
        (_line, before, _version, after) => `${before}${appVersion}${after}`,
      ),
    ],
    [apiPath, api.text.replace(declarations, `export const BONDBOT_VERSION = "${apiVersion}";`)],
    [changelogPath, `${changelog.slice(0, insertAt)}${entry}${changelog.slice(insertAt)}`],
  ];
  for (const [path, text] of updates) {
    writeFileSync(path, text);
    console.log(`Updated ${path}`);
  }
  console.log(
    `BondBot web/desktop: ${web.version} → ${appVersion}; API: ${api.version} → ${apiVersion}.`,
  );
}

try {
  bump(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
