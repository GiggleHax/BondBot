import { createHighlighterCore } from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import shellscript from "@shikijs/langs/shellscript";

// The grammar assigns roles; the chat stylesheet chooses the actual theme colors.
const theme = {
  name: "shell-roles",
  settings: [
    { settings: { foreground: "#ffffff", background: "#000000" } },
    {
      scope: ["entity.name.command.shell", "support.function.builtin.shell"],
      settings: { foreground: "#000001" },
    },
    { scope: "constant.other.option", settings: { foreground: "#000002" } },
    { scope: "string.quoted", settings: { foreground: "#000003" } },
    { scope: "variable", settings: { foreground: "#000004" } },
    { scope: "string.unquoted.argument.shell", settings: { foreground: "#000005" } },
  ],
};
let highlighter: ReturnType<typeof createHighlighterCore> | null = null;
function getHighlighter() {
  if (!highlighter) {
    highlighter = createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
      langs: [shellscript],
      themes: [theme],
    }).catch((error) => {
      highlighter = null;
      throw error;
    });
  }
  return highlighter;
}
const MAX_CACHE_ENTRIES = 200;
const tokenCache = new Map<string, ShellToken[]>();
const subcommands = new Map([
  [
    "git",
    /^(?:add|branch|checkout|clone|commit|diff|fetch|grep|log|merge|pull|push|rebase|remote|restore|rev-parse|show|status|switch|tag)$/,
  ],
  ["gh", /^(?:api|auth|issue|pr|release|repo|run|workflow)$/],
]);
const path = /^(?:\/|~\/|\.\.?\/).+/;

export type ShellToken = {
  text: string;
  kind: "plain" | "command" | "flag" | "string" | "variable" | "path" | "subcommand";
};

export async function tokenizeShell(command: string): Promise<ShellToken[] | undefined> {
  const cached = tokenCache.get(command);
  if (cached) {
    // Refresh LRU order.
    tokenCache.delete(command);
    tokenCache.set(command, cached);
    return cached;
  }
  const grammar = await getHighlighter();
  const lines = grammar.codeToTokensBase(command, {
    lang: "shellscript",
    theme: theme.name,
    tokenizeTimeLimit: 100,
  });
  const tokens: ShellToken[] = [];
  for (const [index, line] of lines.entries()) {
    if (index) tokens.push({ kind: "plain", text: "\n" });
    let previousCommand: string | undefined;
    for (const { content: text, color } of line) {
      let kind: ShellToken["kind"] = "plain";
      switch (color) {
        case "#000001":
          kind = "command";
          break;
        case "#000002":
          kind = text === "--" ? "plain" : "flag";
          break;
        case "#000003":
          kind = "string";
          break;
        case "#000004":
          kind = "variable";
          break;
        case "#000005":
          if (path.test(text)) kind = "path";
          else if (previousCommand && subcommands.get(previousCommand)?.test(text)) {
            kind = "subcommand";
          }
          break;
      }
      if (text.trim()) previousCommand = kind === "command" ? text : undefined;
      tokens.push({ text, kind });
    }
  }
  if (tokens.map(({ text }) => text).join("") !== command) return undefined;
  if (tokenCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = tokenCache.keys().next().value;
    if (oldest !== undefined) tokenCache.delete(oldest);
  }
  tokenCache.set(command, tokens);
  return tokens;
}
