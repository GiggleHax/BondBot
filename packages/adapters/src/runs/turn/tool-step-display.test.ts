import { describe, expect, it } from "vitest";
import { shownCommand, toolStepDisplay } from "./tool-step-display.js";

const event = (name: string, args: Record<string, unknown>, title?: string) => ({
  type: "tool" as const,
  name,
  args,
  executionId: "call-1",
  ...(title ? { title } : {}),
});
const noTool = () => undefined;

describe("shownCommand", () => {
  it("shows a long command whole, with its line breaks", () => {
    const command = `V=/home/example/bin/vault; $V get site-token note\n${"echo ready; ".repeat(40)}`;
    expect(shownCommand(command, [])).toBe(command.trim());
  });

  it.each([
    ["GH_TOKEN=fakevalue1 gh pr list", "GH_TOKEN=[redacted] gh pr list"],
    ["DB_PASS='fake value' ./run.sh", "DB_PASS=[redacted] ./run.sh"],
    ["tool login --password fakevalue1 --json", "tool login --password [redacted] --json"],
    ["tool login --api-key=fakevalue1", "tool login --api-key=[redacted]"],
    ["sshpass -p fakevalue1 ssh host", "sshpass -p [redacted] ssh host"],
    [
      "curl -u admin:fakevalue1 https://example.test",
      "curl -u admin:[redacted] https://example.test",
    ],
    [
      "git clone https://me:fakevalue1@example.test/a.git",
      "git clone https://me:[redacted]@example.test/a.git",
    ],
  ])("hides the secret written in %s", (command, shown) => {
    expect(shownCommand(command, [])).toBe(shown);
  });

  it.each([
    'curl -H "X-Key: $API_KEY" https://example.test',
    "TOKEN=$(vault get site-token) ./deploy.sh",
    'PASSWORD="$DB_PASSWORD" ./run.sh',
    "vault get cloudflare-token note",
    "mkdir -p out && cat pass.txt | sort -u notes:a",
  ])("leaves %s readable", (command) => {
    expect(shownCommand(command, [])).toContain(command.split(" ").at(-1));
    expect(shownCommand(command, [])).not.toContain("[redacted]");
  });

  it("hides a secret the run knows, wherever it stands", () => {
    expect(shownCommand("echo fake-run-secret | base64", ["fake-run-secret"])).not.toContain(
      "fake-run-secret",
    );
  });
});

describe("toolStepDisplay", () => {
  it("titles a command with the bot's own words and keeps the command", () => {
    expect(
      toolStepDisplay(event("shell", { command: "uptime" }, "Checking the server"), noTool, []),
    ).toEqual({ title: "Checking the server", detail: "uptime" });
  });

  it("describes other tools in full, and adds nothing to a bare tool name", () => {
    const query = "why does a tunnel service stop after the machine restarts ".repeat(2).trim();
    expect(toolStepDisplay(event("web_search", { query }), noTool, [])).toEqual({
      title: `Searching the web: ${query}`,
    });
    expect(toolStepDisplay(event("destination_write", {}), noTool, [])).toEqual({});
  });
});
