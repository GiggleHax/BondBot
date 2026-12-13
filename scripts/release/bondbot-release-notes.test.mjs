import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./bondbot-release-notes.mjs", import.meta.url));
const notes = (version) => spawnSync(process.execPath, [script, version], { encoding: "utf8" });

test("publishes only the requested version's Markdown", () => {
  const result = notes("0.28.2");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^- \*\*VPN prompt\*\*/);
  assert.doesNotMatch(result.stdout, /Fewer Sidebar Buttons|\*\*Sidebar\*\*/);
});

test("refuses to publish another version's notes when the version is missing", () => {
  const result = notes("99.99.99");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /No changelog notes for v99\.99\.99/);
  assert.equal(result.stdout, "");
});
