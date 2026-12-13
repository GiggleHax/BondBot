import { droppedTableHtmlText } from "@rakazo/contracts";
import { rehypeDisplayMath } from "./markdown-math";
import type { HastNode } from "./table-utils";

function preserveSkippedTableText() {
  return (tree: HastNode) => {
    const walk = (node: HastNode, inTableCell = false) => {
      const insideCell = inTableCell || node.tagName === "th" || node.tagName === "td";
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (insideCell && child.type === "raw") {
          const value = droppedTableHtmlText(child.value ?? "");
          return value === null ? child : { type: "text", value };
        }
        walk(child, insideCell);
        return child;
      });
    };
    walk(tree);
  };
}

// A whole number, maybe with a short unit ("3.5s", "4GB"), but not part of a name like "v2" or "gpt-4".
const NUMBER_PATTERN =
  /(?<![\p{L}\p{N}_]-?)\d+(?:[.,:/-]\d+)*%?(?=\p{L}{0,3}(?![\p{L}\p{N}_]))(?![.,:/-]\d)/gu;
const NUMBER_SKIPPED_TAGS = new Set(["a", "code", "pre", "table", "svg"]);

/** A formula keeps its digits: math nodes carry `data-math` or a `math-*` class. */
function isMathNode(node: HastNode) {
  if (node.properties?.["data-math"] !== undefined) return true;
  const classes = node.properties?.className;
  return (
    Array.isArray(classes) &&
    classes.some((name) => typeof name === "string" && name.startsWith("math-"))
  );
}

/** Wraps numbers in prose in `rk-chat-number`, which the app's chat colours can tint. */
function markNumbers() {
  const split = (value: string): HastNode[] => {
    const parts: HastNode[] = [];
    let last = 0;
    for (const match of value.matchAll(NUMBER_PATTERN)) {
      const start = match.index;
      if (start > last) parts.push({ type: "text", value: value.slice(last, start) });
      parts.push({
        type: "element",
        tagName: "span",
        properties: { className: ["rk-chat-number"] },
        children: [{ type: "text", value: match[0] }],
      });
      last = start + match[0].length;
    }
    if (parts.length === 0) return [{ type: "text", value }];
    if (last < value.length) parts.push({ type: "text", value: value.slice(last) });
    return parts;
  };
  return (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (!node.children || NUMBER_SKIPPED_TAGS.has(node.tagName ?? "") || isMathNode(node)) return;
      node.children = node.children.flatMap((child) => {
        if (child.type === "text") return split(child.value ?? "");
        walk(child);
        return child;
      });
    };
    walk(tree);
  };
}

function setMarkdownDirection() {
  return (tree: HastNode) => {
    const walk = (node: HastNode, parentTag?: string) => {
      const tag = node.tagName ?? "";
      if (tag === "code" && parentTag !== "pre") {
        node.properties ??= {};
        node.properties.dir = "ltr";
      } else if (/^(?:p|li|h[1-6])$/.test(tag)) {
        node.properties ??= {};
        node.properties.dir = "auto";
      }
      for (const child of node.children ?? []) walk(child, tag);
    };
    walk(tree);
  };
}

export const markdownRehypePlugins = [
  preserveSkippedTableText,
  rehypeDisplayMath,
  setMarkdownDirection,
  markNumbers,
];
