import { describe, expect, it } from "vitest";
import {
  deriveBotContextMode,
  presetContextPolicy,
  resolveBotContextPolicy,
} from "./bot-context.js";

describe("bot-context policy helpers", () => {
  it("expands presets to their expected flags", () => {
    expect(presetContextPolicy("connected")).toEqual({
      contextMode: "connected",
      allowOwnMemory: true,
      allowSharedMemory: true,
      autoMemoryMode: "auto",
      allowOwnSkills: true,
      allowSharedSkills: true,
      autoSkillMode: "auto",
      allowInterBotComms: true,
    });

    expect(presetContextPolicy("isolated")).toEqual({
      contextMode: "isolated",
      allowOwnMemory: true,
      allowSharedMemory: false,
      autoMemoryMode: "auto",
      allowOwnSkills: true,
      allowSharedSkills: false,
      autoSkillMode: "auto",
      allowInterBotComms: false,
    });

    expect(presetContextPolicy("chat_only")).toEqual({
      contextMode: "chat_only",
      allowOwnMemory: false,
      allowSharedMemory: false,
      autoMemoryMode: "off",
      allowOwnSkills: false,
      allowSharedSkills: false,
      autoSkillMode: "off",
      allowInterBotComms: false,
    });
  });

  it("derives exact preset or custom mode from flags", () => {
    expect(deriveBotContextMode(presetContextPolicy("connected"))).toBe("connected");
    expect(deriveBotContextMode(presetContextPolicy("isolated"))).toBe("isolated");
    expect(deriveBotContextMode(presetContextPolicy("chat_only"))).toBe("chat_only");

    expect(
      deriveBotContextMode({
        ...presetContextPolicy("connected"),
        autoMemoryMode: "ask",
      }),
    ).toBe("custom");

    expect(
      deriveBotContextMode({
        ...presetContextPolicy("isolated"),
        allowSharedSkills: true,
      }),
    ).toBe("custom");
  });

  it("resolves defaults and legacy isolated memoryScope cleanly", () => {
    expect(resolveBotContextPolicy(null)).toEqual(presetContextPolicy("connected"));

    const legacyIsolated = resolveBotContextPolicy({ memoryScope: "isolated" });
    expect(legacyIsolated.allowSharedMemory).toBe(false);
    expect(legacyIsolated.allowOwnMemory).toBe(true);
    expect(legacyIsolated.contextMode).toBe("custom");

    const explicit = resolveBotContextPolicy({
      contextMode: "isolated",
      allowOwnMemory: true,
      allowSharedMemory: false,
      autoMemoryMode: "ask",
      allowOwnSkills: true,
      allowSharedSkills: false,
      autoSkillMode: "off",
      allowInterBotComms: false,
    });
    expect(explicit.contextMode).toBe("custom");
    expect(explicit.autoMemoryMode).toBe("ask");
    expect(explicit.autoSkillMode).toBe("off");
  });
});
