import { readFileSync, writeFileSync } from "node:fs";

const [version, output] = process.argv.slice(2);
const changelog = readFileSync(
  new URL("../../docs/bondbot/CHANGELOG-BONDBOT.md", import.meta.url),
  "utf8",
);
const heading = `v${version}`;
const section = changelog
  .split(/^##[ \t]+/m)
  .slice(1)
  .find((entry) => entry.split(/\s/, 1)[0] === heading);
const notes = section?.slice(section.indexOf("\n") + 1).trim();
if (!section?.includes("\n") || !notes) {
  console.error(`No changelog notes for ${heading}.`);
  process.exitCode = 1;
} else if (output) {
  writeFileSync(output, `${notes}\n`);
} else {
  process.stdout.write(`${notes}\n`);
}
