import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./bump-bondbot-version.mjs", import.meta.url));
const web = "apps/web/src/lib/bondbot-version.ts";
const desktop = "apps/desktop/package.json";
const api = "packages/contracts/src/bondbot-version.ts";
const changelog = "docs/bondbot/CHANGELOG-BONDBOT.md";
const declaration = (version) => `export const BONDBOT_VERSION = "${version}";\n`;

function fixture(t, desktopVersion = "0.37.1") {
  const cwd = mkdtempSync(join(tmpdir(), "bondbot-bump-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const initial = {
    [web]: declaration("0.37.1"),
    [desktop]: `{\n  "name": "@rakazo/desktop",\n  "version": "${desktopVersion}"\n}\n`,
    [api]: declaration("1.39.1"),
    [changelog]:
      "# BondBot changelog\n\n## v0.37.1 / 1.39.1 (2026-12-15)  Previous\n\nOld notes.\n",
  };
  for (const [path, text] of Object.entries(initial)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  return {
    initial,
    read: (path) => readFileSync(join(cwd, path), "utf8"),
    run: (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" }),
  };
}

for (const [kind, appVersion, apiVersion] of [
  ["patch", "0.37.2", "1.39.2"],
  ["minor", "0.38.0", "1.40.0"],
  ["major", "1.0.0", "2.0.0"],
]) {
  test(`${kind} updates the web, desktop, API and changelog together`, (t) => {
    const repo = fixture(t);
    const result = repo.run(kind, "Signed Mac build", "- Verify the signed installer.");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(repo.read(web), declaration(appVersion));
    assert.equal(JSON.parse(repo.read(desktop)).version, appVersion);
    assert.equal(repo.read(api), declaration(apiVersion));
    assert.match(
      repo.read(changelog).split("\n")[2],
      /^## v\S+ \/ \S+ \(\d{4}-\d{2}-\d{2}\) {2}Signed Mac build$/,
    );
    assert.ok(repo.read(changelog).includes(`## v${appVersion} / ${apiVersion} (`));
    assert.ok(
      repo.read(changelog).includes("- Verify the signed installer.\n\n## v0.37.1 / 1.39.1"),
    );
  });
}

test("refuses to write anything if the app versions disagree", (t) => {
  const repo = fixture(t, "0.37.0");
  const result = repo.run("patch", "Example", "- Notes.");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Web and desktop versions disagree/);
  for (const [path, text] of Object.entries(repo.initial)) assert.equal(repo.read(path), text);
});

test("requires release notes before changing any files", (t) => {
  const repo = fixture(t);
  const result = repo.run("patch", "Example");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Usage:/);
  for (const [path, text] of Object.entries(repo.initial)) assert.equal(repo.read(path), text);
});
