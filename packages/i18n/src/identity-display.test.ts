import { setupI18n } from "@lingui/core";
import { describe, expect, it } from "vitest";
import { identityLabels } from "./identity-display.js";

describe("identityLabels", () => {
  it("falls back to English labels when no locale has been activated", () => {
    expect(identityLabels(setupI18n())).toEqual({
      bot: "Bot",
      group: "Group",
      space: "Space",
      chats: "Chats",
      routine: "Routine",
      member: "Member",
      subagent: "subagent",
      owner: "Owner",
    });
  });

  it("uses active locale translations when activated", () => {
    const lingui = setupI18n({
      locale: "de",
      messages: { de: { Bot: "Roboter" } },
    });
    expect(identityLabels(lingui).bot).toBe("Roboter");
  });
});
