// @vitest-environment jsdom

import type { MessageBlock } from "@rakazo/contracts";
import type { ComponentProps } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  stepDetailsPreference,
  typingEffectPreference,
} from "../../../lib/preferences/chat-style-prefs";
import { LIVE_STEP_WINDOW, WorkTimeline } from "./WorkTimeline";
import { workOf } from "./work-steps";

type Step = Extract<MessageBlock, { kind: "steps" }>["steps"][number];

const NOW = Date.parse("2026-12-07T18:00:00.000Z");
/** A time this many seconds from the start of the run. */
const at = (seconds: number) => new Date(NOW + seconds * 1_000).toISOString();
const tools = (...steps: Step[]): MessageBlock => ({ kind: "steps", steps });
const call = (label: string, from: number, to?: number, title?: string, detail?: string): Step => ({
  label,
  count: 1,
  callTimes: [{ startedAt: at(from), ...(to && { finishedAt: at(to) }), title, detail }],
});

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  typingEffectPreference.set(false);
  stepDetailsPreference.set(true);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

function mount() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  const get = (selector: string) => container.querySelector<HTMLElement>(selector);
  return {
    container,
    get,
    all: (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)],
    render: (
      blocks: MessageBlock[],
      live: boolean,
      more: Pick<ComponentProps<typeof WorkTimeline>, "replying" | "loadUsage"> = {},
    ) =>
      flushSync(() =>
        root.render(
          <WorkTimeline work={workOf(blocks, true)!} live={live} finishedAt={at(15)} {...more} />,
        ),
      ),
    header: () => get("button[aria-controls]")!,
    open: () => get("button[aria-controls]")!.getAttribute("aria-expanded"),
    click: (element: HTMLElement) => flushSync(() => element.click()),
  };
}

const row = (view: ReturnType<typeof mount>, text: string) =>
  view.all("[data-work-row]").find((item) => item.textContent?.includes(text))!;

describe("WorkTimeline", () => {
  it("keeps code and thinking folded while working until a step is clicked", () => {
    stepDetailsPreference.set(false);
    const view = mount();
    const think: MessageBlock = { kind: "reasoning", reasoning: "I should look first." };
    view.render([think], true);
    expect(view.open()).toBe("false");

    const untitled = call("Shell", 0, 1, undefined, "cd /tmp && curl https://example.test");
    const running = call("Shell", 1, undefined, "Check the page", "curl x");
    view.render([think, tools(untitled, running)], true);
    expect(view.open()).toBe("true");
    expect(view.container.textContent).not.toContain("curl");
    expect(view.container.textContent).not.toContain("I should look first.");
    view.click(row(view, "Check the page").querySelector("button")!);
    expect(row(view, "Check the page").querySelector("pre")?.textContent).toBe("curl x");
  });

  it("opens the running step with its thinking and the whole command", () => {
    const view = mount();
    const command = `curl https://example.test/${"a".repeat(300)}\necho done`;
    const think: MessageBlock = { kind: "reasoning", reasoning: "I should look first." };
    view.render([think], true);
    expect(view.header().textContent).toBe("Thinking…");
    expect(view.get("[data-work-row]")?.textContent).toContain("I should look first.");

    view.render([think, tools(call("Shell", 0, undefined, "Check the page", command))], true);
    expect(view.header().textContent).toContain("Working…step 1");
    const step = row(view, "Check the page");
    expect(step.querySelector("[inert]")).toBeNull();
    expect(step.textContent).toContain("I should look first.");
    expect(step.querySelector("pre")?.textContent).toBe(command);
  });

  it("highlights shell words without changing the command text", async () => {
    const view = mount();
    const command = `git log --oneline -- ./src | head -12; git grep -l '<tag>' 2>/dev/null
echo "$HOME" \\$NO`;
    view.render([tools(call("Shell", 0, undefined, "Inspect changes", command))], true);
    const block = row(view, "Inspect changes").querySelector("pre")!;
    const words = (kind: string) =>
      [...block.querySelectorAll(`[data-shell-token="${kind}"]`)].map((token) => token.textContent);

    await vi.waitFor(() => expect(words("command")).toEqual(["git", "head", "git", "echo"]));
    expect(block.textContent).toBe(command);
    expect(block.querySelector("tag")).toBeNull();
    expect(words("subcommand")).toEqual(["log", "grep"]);
    expect(words("flag")).toEqual(["--oneline", "-12", "-l"]);
    expect(words("path")).toEqual(["./src", "/dev/null"]);
    expect(words("string")).toEqual(["'<tag>'", '"', '"']);
    expect(words("variable")).toEqual(["$HOME"]);
  });

  it("keeps the highlighted shell command when completed usage loads", async () => {
    const view = mount();
    const command = "git log --oneline\nhead -12";
    view.render([tools(call("Shell cmd on device", 0, 2, "Inspect changes", command))], false, {
      loadUsage: async () => [[{ arguments: JSON.stringify({ command }), result: "output" }]],
    });
    view.click(view.header());
    view.click(row(view, "Inspect changes").querySelector("button")!);
    await vi.waitFor(() => expect(view.get("[data-testid=tool-usage-call]")).not.toBeNull());
    const block = view.get("[data-testid=tool-step-command]");
    expect(block?.textContent).toBe(command);
    await vi.waitFor(() =>
      expect(block?.querySelector('[data-shell-token="flag"]')?.textContent).toBe("--oneline"),
    );
    expect(view.get("[data-testid=tool-usage-call]")?.textContent).toContain("output");
  });

  it("leaves non-shell details as plain text", () => {
    const view = mount();
    const detail = "git log --oneline";
    view.render([tools(call("Find tool", 0, undefined, "Find a tool", detail))], true);
    const block = row(view, "Find a tool").querySelector("pre")!;
    expect(block.textContent).toBe(detail);
    expect(block.querySelector("[data-shell-token]")).toBeNull();
  });

  it("formats structured arguments and results without rewriting plain text", async () => {
    const view = mount();
    const detail = "First paragraph.\n\nSecond paragraph.";
    const plain = "[INFO] first line\nsecond line";
    view.render([tools(call("Ask user", 0, 2), call("Shell", 3, 4))], false, {
      loadUsage: async () => [
        [
          {
            arguments: JSON.stringify({ question: "Continue?", detail }),
            result: '["yes",{"ok":true}]',
          },
        ],
        [{ arguments: '{"truncated":', result: plain }],
      ],
    });
    view.click(view.header());
    view.click(row(view, "Ask user").querySelector("button")!);
    view.click(row(view, "Shell").querySelector("button")!);
    await vi.waitFor(() => expect(view.all("[data-testid=tool-usage-call]")).toHaveLength(2));

    const texts = (label: string) =>
      [...row(view, label).querySelectorAll("[data-testid=tool-usage-call] pre")].map(
        (block) => block.textContent,
      );
    expect(texts("Ask user")).toEqual([
      '{\n  "question": "Continue?",\n  "detail": "First paragraph.\\n\\nSecond paragraph."\n}',
      '[\n  "yes",\n  {\n    "ok": true\n  }\n]',
    ]);
    expect(texts("Shell")).toEqual(['{"truncated":', plain]);
  });

  it("closes a finished step, which a click opens again", () => {
    const view = mount();
    view.render(
      [tools(call("Shell", 0, 2, "Check the page", "curl x"), call("Read file", 2))],
      true,
    );
    const step = row(view, "Check the page");
    expect(step.querySelector("[inert]")).not.toBeNull();
    expect(step.textContent).toContain("2s");
    view.click(step.querySelector("button")!);
    expect(step.querySelector("[inert]")).toBeNull();
  });

  it("shows that it thinks between steps", () => {
    const view = mount();
    view.render([tools(call("Shell", 0, 2, "Check the page"))], true);
    expect(row(view, "Thinking…").hasAttribute("inert")).toBe(false);
    view.render([tools(call("Shell", 0, 2, "Check the page"), call("Read file", 3))], true);
    // Its place is kept, so the list does not jump as the bot goes back to thinking.
    expect(row(view, "Thinking…").hasAttribute("inert")).toBe(true);
  });

  it("lists only the latest steps of a long live run until asked", () => {
    const view = mount();
    const steps = Array.from({ length: LIVE_STEP_WINDOW + 3 }, (_, i) =>
      call("Shell", i, i + 1, `Step ${i}.`),
    );
    view.render([tools(...steps)], true);
    expect(view.container.textContent).not.toContain("Step 2.");
    expect(view.container.textContent).toContain("Step 3.");
    const earlier = view.get('[data-testid="tool-rows-hidden"]')!;
    expect(earlier.textContent).toBe("+3 earlier steps");
    view.click(earlier);
    expect(view.container.textContent).toContain("Step 0.");
  });

  it("folds once the reply begins and tells what was done when it ends", () => {
    const view = mount();
    const steps = [tools(call("Shell", 0, 2), call("Web search", 2, 9), call("bash", 9, 11))];
    view.render(steps, true);
    expect(view.open()).toBe("true");
    view.render(steps, true, { replying: true });
    expect(view.open()).toBe("false");
    expect(view.header().textContent).toContain("Replying…");
    view.render(steps, false);
    expect(view.open()).toBe("false");
    expect(view.header().textContent).toContain("Done3 tools15s");
    expect(view.all("[data-work-target]").map((dot) => dot.dataset.workTarget)).toEqual([
      "shell",
      "web",
    ]);
    view.click(view.header());
    expect(view.open()).toBe("true");
  });

  it("stays closed by hand while more steps arrive", () => {
    const view = mount();
    view.render([tools(call("Shell", 0))], true);
    view.click(view.header());
    view.render([tools(call("Shell", 0, 1), call("Read file", 1))], true);
    expect(view.open()).toBe("false");
  });

  it("marks failed steps, and how many of a repeated one", () => {
    const view = mount();
    view.render(
      [
        tools(
          { ...call("Shell", 0, 1, "Try once"), outcomes: { failed: 1 } },
          { label: "Read file", count: 3, outcomes: { failed: 2 } },
        ),
      ],
      false,
    );
    expect(row(view, "Try once").textContent).toContain("Failed");
    expect(row(view, "Read file ×3").textContent).toContain("2 of 3 failed");
    expect(view.get('[data-work-target="failed"]')).not.toBeNull();
  });

  it("shows milestones and what the bot wrote before a step above it", () => {
    const view = mount();
    view.render(
      [
        tools(call("Read file", 0, 1), {
          ...call("Shell", 1, 2, "Save event"),
          milestone: "Notes read",
          note: "The meeting is with **Anna**.",
        }),
      ],
      false,
    );
    const lines = view.all("ol > li").map((line) => line.textContent);
    expect(lines.slice(1, 3)).toEqual(["Notes read", "The meeting is with Anna."]);
    expect(view.get("strong")?.textContent).toBe("Anna");
  });

  it("clocks only calls of three minutes or more, once per minute shown", () => {
    const view = mount();
    const stamps = () => view.all("time").map((time) => time.getAttribute("datetime"));
    view.render([tools(call("Shell", 0, 190))], false);
    // The header already shows that minute.
    expect(stamps()).toEqual([at(190)]);
    view.render([tools(call("Shell", 0, 190), call("Read file", 190, 400))], false);
    expect(stamps()).toEqual([at(400), at(190), at(400)]);
    view.render([tools({ label: "Shell", count: 1 })], false);
    expect(stamps()).toEqual([]);
  });

  it("keeps natural panel height while live instead of locking peak height after steps shrink", () => {
    const view = mount();
    const first = call("Shell", 0, undefined, "Run command", `echo ${"a".repeat(200)}`);
    view.render([{ kind: "reasoning", reasoning: "Checking details." }, tools(first)], true);
    const panel = view.get(`#${CSS.escape(view.header().getAttribute("aria-controls")!)}`)!;
    expect(panel.style.height).toBe("");
    for (const child of panel.querySelectorAll<HTMLElement>(":scope > div")) {
      expect(child.style.height).toBe("");
      expect(child.style.minHeight).toBe("");
    }

    // Completing the first step and moving to a compact step must not leave a locked height behind.
    view.render(
      [
        { kind: "reasoning", reasoning: "Checking details." },
        tools(
          { ...first, callTimes: [{ ...first.callTimes![0]!, finishedAt: at(2) }] },
          call("Web", 2),
        ),
      ],
      true,
    );
    expect(panel.style.height).toBe("");
    for (const child of panel.querySelectorAll<HTMLElement>(":scope > div")) {
      expect(child.style.height).toBe("");
      expect(child.style.minHeight).toBe("");
    }
  });
});
