import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { darkTokens, lightTokens, webDarkTokens, webLightTokens } from "@rakazo/ui-tokens";
import { describe, expect, it } from "vitest";
import {
  botEyeInk,
  botEyeTone,
  botNameColor,
  chatUserBubbleColors,
  contrastRatio,
  personColors,
  resolvePersonaColorDef,
} from "./bot-avatar-colors.js";

describe("botEyeTone", () => {
  it("cuts eyes in the page color unless the body is nearly white or black", () => {
    expect(botEyeTone("#FF5EB1")).toBe("page");
    // White cut-outs would fade on a pale amber body in light mode.
    expect(botEyeTone("#FFAF38")).toBe("dark");
    expect(botEyeTone("#FFFFFF")).toBe("dark");
    expect(botEyeTone("#111111")).toBe("light");
  });
});

describe("chatUserBubbleColors", () => {
  it("tints a dark bubble with the bot's hue under readable text", () => {
    const red = chatUserBubbleColors("#EF4444::shape_2", "bot-1")!;
    const blue = chatUserBubbleColors("#2A92FE", "bot-1")!;
    expect(red.foreground).toBe("#FFFFFF");
    expect(red.background).not.toBe(blue.background);
    // A bot saved with a color's earlier value wears that color's current bubble.
    expect(chatUserBubbleColors("#64748B", "bot-1")).toEqual(
      chatUserBubbleColors("#94A3B8", "bot-1"),
    );
  });

  it.each(BOT_COLOR_LIST.filter((color) => color.id !== "white"))(
    "keeps $name quiet: dark, with white text well above 7:1",
    ({ hex }) => {
      const bubble = chatUserBubbleColors(hex, "bot-1");
      expect(bubble).toBeDefined();
      expect(bubble!.foreground).toBe("#FFFFFF");
      expect(contrastRatio(bubble!.background, bubble!.foreground)).toBeGreaterThanOrEqual(7);
    },
  );

  it("gives custom photo avatars a stable, accessible chromatic fallback", () => {
    const dataPhoto = "data:image/png;base64,AAAA";
    const filePhoto = "/api/v1/bot-avatars/space-1/bot-1/0123456789abcdef0123456789abcdef";
    const chromaticIds = new Set(
      BOT_COLOR_LIST.filter(({ id }) => id !== "white" && id !== "gray").map(({ id }) => id),
    );
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const id = `bot-photo-${i}`;
      const def = resolvePersonaColorDef(id, dataPhoto);
      expect(chromaticIds.has(def.id)).toBe(true);
      expect(resolvePersonaColorDef(id, filePhoto)).toEqual(def);

      const fromData = chatUserBubbleColors(dataPhoto, id);
      const fromFile = chatUserBubbleColors(filePhoto, id);
      expect(fromData).toBeDefined();
      expect(fromFile).toEqual(fromData);
      expect(fromData).toEqual(chatUserBubbleColors(def.hex, id));
      expect(fromData!.foreground).toBe("#FFFFFF");
      expect(contrastRatio(fromData!.background, fromData!.foreground)).toBeGreaterThanOrEqual(7);
      seen.add(fromData!.background);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("keeps the neutral bubble for explicit white avatars while honoring explicit slate", () => {
    expect(chatUserBubbleColors("#FFFFFF", "bot-1")).toBeUndefined();
    expect(chatUserBubbleColors("#fff", "bot-1")).toBeUndefined();
    expect(chatUserBubbleColors("white", "bot-1")).toBeUndefined();
    expect(chatUserBubbleColors("#FFFFFF::shape_0", "bot-1")).toBeUndefined();
    expect(chatUserBubbleColors("#94A3B8", "bot-1")).toBeDefined();
  });
});

it("cuts bot eyes in the page color unless the body is nearly white", () => {
  const dark = { background: "#121212", foreground: "#F5F5F5" };
  const light = { background: "#FFFFFF", foreground: "#1C1C1C" };
  expect(botEyeInk("#FF5EB1", dark)).toBe("#121212");
  expect(botEyeInk("#FF5EB1", light)).toBe("#FFFFFF");
  expect(botEyeInk("#FFFFFF", light)).toBe("#1C1C1C");
});

it("gives each person a readable bubble apart from a bot's in every theme", () => {
  for (const surface of [lightTokens, darkTokens, webLightTokens, webDarkTokens]) {
    for (let person = 0; person < 40; person += 1) {
      const colors = personColors(`person-${person}`, surface);
      expect(colors.bubble).not.toBe(surface.muted);
      expect(contrastRatio(surface.foreground, colors.bubble)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.name, colors.bubble)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.name, surface.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.avatarText, colors.avatar)).toBeGreaterThanOrEqual(3);
    }
  }
});

it("keeps peer names readable for every palette color on light and dark bubbles", () => {
  for (const surface of [lightTokens, darkTokens, webLightTokens, webDarkTokens]) {
    for (const { hex } of BOT_COLOR_LIST) {
      const tint = botNameColor(hex, surface);
      expect(contrastRatio(tint, surface.muted)).toBeGreaterThanOrEqual(4.5);
      if (contrastRatio(hex, surface.muted) >= 4.5) expect(tint).toBe(hex);
    }
  }
});
