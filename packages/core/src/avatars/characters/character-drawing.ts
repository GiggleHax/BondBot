import { lightTokens } from "@rakazo/ui-tokens";
import { contrastRatio } from "../bot-avatar-colors.js";
import { logoAvatarEyeInk } from "../logo-avatar-art.js";

export type CharacterSvgNode =
  | {
      kind: "path";
      d: string;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      strokeOpacity?: number;
      strokeLinecap?: "round" | "square" | "butt";
      strokeLinejoin?: "round" | "miter" | "bevel";
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill?: string;
      fillOpacity?: number;
      opacity?: number;
      transform?: string;
    }
  | {
      kind: "g";
      children: readonly CharacterSvgNode[];
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      strokeLinecap?: "round" | "square" | "butt";
      opacity?: number;
      transform?: string;
    };

export interface CharacterGradientStop {
  offset: string;
  color: string;
  opacity?: number;
}

export type CharacterGradient =
  | {
      kind: "radial";
      id: string;
      cx: string;
      cy: string;
      r: string;
      stops: readonly CharacterGradientStop[];
    }
  | {
      kind: "linear";
      id: string;
      x1: string;
      y1: string;
      x2: string;
      y2: string;
      stops: readonly CharacterGradientStop[];
    };

export interface CharacterEyeSpec {
  lx: number;
  rx: number;
  cy: number;
  width: number;
  height: number;
  ink: string;
  glint: boolean;
  glintInk: string;
  glintOpacity: number;
}

export interface CharacterPalette {
  base: string;
  light: string;
  shadow: string;
  deep: string;
  rim: string;
  eyeInk: string;
  glintInk: string;
}

export interface CharacterAvatarArtwork {
  headOrigin: string;
  eyeOrigin: string;
  gradients: readonly CharacterGradient[];
  back: readonly CharacterSvgNode[];
  body: readonly CharacterSvgNode[];
  eyes: CharacterEyeSpec;
  eyeExtras: readonly CharacterSvgNode[];
  front: readonly CharacterSvgNode[];
  palette: CharacterPalette;
}

function fullHex(hex: string): string {
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) return `#${[...hex.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : "#a97efe";
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function rgbHex(channels: readonly [number, number, number]): string {
  return `#${channels
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const a = fullHex(hexA);
  const b = fullHex(hexB);
  return rgbHex([
    channel(a, 0) * (1 - t) + channel(b, 0) * t,
    channel(a, 1) * (1 - t) + channel(b, 1) * t,
    channel(a, 2) * (1 - t) + channel(b, 2) * t,
  ]);
}

function shadeHex(hex: string, factor: number): string {
  const full = fullHex(hex);
  return rgbHex([channel(full, 0) * factor, channel(full, 1) * factor, channel(full, 2) * factor]);
}

export function characterPalette(
  rawColor: string,
  page: { background: string; foreground: string } = lightTokens,
): CharacterPalette {
  const base = fullHex(rawColor);
  const eyeInk = logoAvatarEyeInk(base, page);
  const eyeDark = "#121318";
  return {
    base,
    light: mixHex(base, "#ffffff", 0.24),
    shadow: shadeHex(base, 0.76),
    deep: shadeHex(base, 0.48),
    rim: mixHex(base, "#ffffff", 0.78),
    eyeInk,
    glintInk: contrastRatio(eyeInk, eyeDark) < 2 ? "#ffffff" : "#121318",
  };
}

export const pth = (
  d: string,
  extra: Omit<Extract<CharacterSvgNode, { kind: "path" }>, "kind" | "d"> = {},
): CharacterSvgNode => ({ kind: "path", d, ...extra });

export const rct = (
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Omit<
    Extract<CharacterSvgNode, { kind: "rect" }>,
    "kind" | "x" | "y" | "width" | "height"
  > = {},
): CharacterSvgNode => ({ kind: "rect", x, y, width, height, ...extra });

export const cir = (
  cx: number,
  cy: number,
  r: number,
  extra: Omit<Extract<CharacterSvgNode, { kind: "circle" }>, "kind" | "cx" | "cy" | "r"> = {},
): CharacterSvgNode => ({ kind: "circle", cx, cy, r, ...extra });

export const ell = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  extra: Omit<
    Extract<CharacterSvgNode, { kind: "ellipse" }>,
    "kind" | "cx" | "cy" | "rx" | "ry"
  > = {},
): CharacterSvgNode => ({ kind: "ellipse", cx, cy, rx, ry, ...extra });

export const grp = (
  children: readonly CharacterSvgNode[],
  extra: Omit<Extract<CharacterSvgNode, { kind: "g" }>, "kind" | "children"> = {},
): CharacterSvgNode => ({ kind: "g", children, ...extra });

export function skinGradient(
  uid: string,
  skin: { light: string; base: string; shadow: string },
  cy = "34%",
): CharacterGradient {
  return {
    kind: "radial",
    id: `char-skin-${uid}`,
    cx: "44%",
    cy,
    r: "72%",
    stops: [
      { offset: "0%", color: skin.light },
      { offset: "56%", color: skin.base },
      { offset: "100%", color: skin.shadow },
    ],
  };
}

export function rim(uid: string, d: string, strokeWidth = 2.4): CharacterSvgNode {
  return pth(d, {
    fill: "none",
    stroke: `url(#char-rim-${uid})`,
    strokeWidth,
    strokeLinecap: "round",
  });
}

export type DesignSpec = {
  bodyGradientCy?: string;
  headOrigin: string;
  eyeOrigin: string;
  build: (
    uid: string,
    p: CharacterPalette,
    bodyFill: string,
    flat: boolean,
  ) => {
    extraGradients?: readonly CharacterGradient[];
    back?: readonly CharacterSvgNode[];
    body: readonly CharacterSvgNode[];
    eyes?: Partial<CharacterEyeSpec>;
    eyeExtras?: readonly CharacterSvgNode[];
    front?: readonly CharacterSvgNode[];
  };
};
