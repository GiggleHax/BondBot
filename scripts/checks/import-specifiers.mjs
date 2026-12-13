const REGEX_LITERAL = String.raw`(?<=(?:[(,=:\[!&|?{;>]|return)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/`;
const BINDINGS = String.raw`(?:[\w$]+|\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})(?:\s*,\s*(?:\*\s*as\s+[\w$]+|\{[^}]*\}))?`;
// \x60 is a backtick.
const TEMPLATE_REST = String.raw`(?:\\[\s\S]|[^\\\x60])*`;
// One left-to-right pass. Comments, strings, templates and regex literals are consumed as they
// are met, so the word "import" inside them is never read as code.
const TOKEN = new RegExp(
  [
    String.raw`\/\/[^\n]*`,
    String.raw`\/\*[\s\S]*?\*\/`,
    REGEX_LITERAL,
    String.raw`(?<![\w$.])(?:import|export)\b\s*(?:type\s+)?(?:${BINDINGS}\s*from\s*)?["']([^"'\n]+)["']`,
    // A template specifier is cut at its first interpolation, which still shows where it points.
    String.raw`(?<![\w$.])(?:import|require)\s*\(\s*(?:["']([^"'\n]+)["']|\x60([^\x60$\\]+)(?:\$\{${TEMPLATE_REST})?\x60)`,
    String.raw`"(?:\\.|[^"\\\n])*"`,
    String.raw`'(?:\\.|[^'\\\n])*'`,
    String.raw`\x60${TEMPLATE_REST}\x60`,
  ].join("|"),
  "g",
);

/**
 * Every import, re-export, import() and require() in a source text, in order. `kind` is "type"
 * for a type-only import or export, "dynamic" for import(), and "static" otherwise.
 */
export function extractImports(source) {
  const imports = [];
  for (const match of source.matchAll(TOKEN)) {
    const specifier = match[1] ?? match[2] ?? match[3];
    if (!specifier) continue;
    const kind = match[1]
      ? /^(?:import|export)\s+type\b/.test(match[0])
        ? "type"
        : "static"
      : match[0].startsWith("import")
        ? // `typeof import("pkg")` is a type query: it loads nothing.
          /\btypeof\s*$/.test(source.slice(Math.max(0, match.index - 16), match.index))
          ? "type"
          : "dynamic"
        : "static";
    imports.push({ specifier, kind });
  }
  return imports;
}
