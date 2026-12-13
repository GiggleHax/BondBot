import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import { botsAndSparks } from "./bots-and-sparks.js";
import { characterCrew } from "./character-crew.js";
import type {
  CharacterAvatarArtwork,
  CharacterEyeSpec,
  CharacterGradient,
  CharacterPalette,
  CharacterSvgNode,
  DesignSpec,
} from "./character-drawing.js";
import { characterPalette } from "./character-drawing.js";
import { critters } from "./critters.js";
import { funAndPlayful } from "./fun-and-playful.js";
import { spiritsAndBlobs } from "./spirits-and-blobs.js";
import { tactileCharms } from "./tactile-charms.js";

export type {
  CharacterAvatarArtwork,
  CharacterEyeSpec,
  CharacterGradient,
  CharacterGradientStop,
  CharacterPalette,
  CharacterSvgNode,
} from "./character-drawing.js";
export { characterPalette } from "./character-drawing.js";

export const CHARACTER_AVATAR_VIEWBOX = "0 0 100 100";

function standardGradients(uid: string, p: CharacterPalette, cy = "32%"): CharacterGradient[] {
  return [
    {
      kind: "radial",
      id: `char-body-${uid}`,
      cx: "44%",
      cy,
      r: "72%",
      stops: [
        { offset: "0%", color: p.light },
        { offset: "52%", color: p.base },
        { offset: "100%", color: p.shadow },
      ],
    },
    {
      kind: "linear",
      id: `char-rim-${uid}`,
      x1: "0",
      y1: "0",
      x2: "1",
      y2: "1",
      stops: [
        { offset: "0%", color: p.rim, opacity: 0.55 },
        { offset: "50%", color: p.rim, opacity: 0.1 },
        { offset: "100%", color: p.rim, opacity: 0 },
      ],
    },
  ];
}

function defaultEyes(
  p: CharacterPalette,
  overrides: Partial<CharacterEyeSpec> = {},
): CharacterEyeSpec {
  return {
    lx: 41,
    rx: 59,
    cy: 55,
    width: 9,
    height: 14.5,
    ink: p.eyeInk,
    glint: true,
    glintInk: p.glintInk,
    glintOpacity: 0.22,
    ...overrides,
  };
}

const DESIGNS: Readonly<Record<CharacterBotAvatarSet, DesignSpec>> = {
  ...spiritsAndBlobs,
  ...critters,
  ...botsAndSparks,
  ...tactileCharms,
  ...characterCrew,
  ...funAndPlayful,
};

export function characterAvatarArt(
  set: CharacterBotAvatarSet,
  color: string,
  idPrefix = "char",
  options: {
    page?: { background: string; foreground: string };
    flat?: boolean;
  } = {},
): CharacterAvatarArtwork {
  const palette = characterPalette(color, options.page);
  const spec = (Object.hasOwn(DESIGNS, set) ? DESIGNS[set] : undefined) ?? DESIGNS.beamo;
  const flat = options.flat ?? false;
  const bodyFill = flat ? palette.base : `url(#char-body-${idPrefix})`;
  const built = spec.build(idPrefix, palette, bodyFill, flat);
  const rimUrl = `url(#char-rim-${idPrefix})`;
  const flattenNode = (node: CharacterSvgNode): CharacterSvgNode => {
    if (node.kind === "g") {
      return {
        ...node,
        ...(node.stroke === rimUrl ? { stroke: palette.rim } : {}),
        children: node.children.map(flattenNode),
      };
    }
    if ("stroke" in node && node.stroke === rimUrl) {
      if (node.kind === "path" && node.strokeOpacity === undefined) {
        return { ...node, stroke: palette.rim, strokeOpacity: 0.3 };
      }
      return { ...node, stroke: palette.rim };
    }
    return node;
  };
  const normalizeNodes = (nodes: readonly CharacterSvgNode[]) =>
    flat ? nodes.map(flattenNode) : nodes;
  const gradients: CharacterGradient[] = flat
    ? []
    : [
        ...standardGradients(idPrefix, palette, spec.bodyGradientCy),
        ...(built.extraGradients ?? []),
      ];
  return {
    headOrigin: spec.headOrigin,
    eyeOrigin: spec.eyeOrigin,
    gradients,
    back: normalizeNodes(built.back ?? []),
    body: normalizeNodes(built.body),
    eyes: defaultEyes(palette, built.eyes),
    eyeExtras: normalizeNodes(built.eyeExtras ?? []),
    front: normalizeNodes(built.front ?? []),
    palette,
  };
}

function escapeXmlAttr(value: string | number): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function serializeAttrs(attrs: Record<string, string | number | undefined>): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeXmlAttr(v!)}"`)
    .join("");
}

function serializeNode(node: CharacterSvgNode): string {
  if (node.kind === "path") {
    return `<path${serializeAttrs({
      d: node.d,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      "stroke-opacity": node.strokeOpacity,
      "stroke-linecap": node.strokeLinecap,
      "stroke-linejoin": node.strokeLinejoin,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "rect") {
    return `<rect${serializeAttrs({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      rx: node.rx,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "circle") {
    return `<circle${serializeAttrs({
      cx: node.cx,
      cy: node.cy,
      r: node.r,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      stroke: node.stroke,
      "stroke-width": node.strokeWidth,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  if (node.kind === "ellipse") {
    return `<ellipse${serializeAttrs({
      cx: node.cx,
      cy: node.cy,
      rx: node.rx,
      ry: node.ry,
      fill: node.fill,
      "fill-opacity": node.fillOpacity,
      opacity: node.opacity,
      transform: node.transform,
    })}/>`;
  }
  return `<g${serializeAttrs({
    fill: node.fill,
    stroke: node.stroke,
    "stroke-width": node.strokeWidth,
    "stroke-linecap": node.strokeLinecap,
    opacity: node.opacity,
    transform: node.transform,
  })}>${node.children.map(serializeNode).join("")}</g>`;
}

/** Static transparent-corner SVG portrait of a character set, for notifications and stills. */
export function characterAvatarSvg(set: CharacterBotAvatarSet, color: string, size = 96): string {
  const art = characterAvatarArt(set, color, "still", { flat: true });
  const { lx, rx, cy, width, height, ink } = art.eyes;
  const r = width / 2;
  const eyes = [lx, rx]
    .map(
      (cx) =>
        `<rect${serializeAttrs({
          x: cx - r,
          y: cy - height / 2,
          width,
          height,
          rx: r,
          fill: ink,
        })}/>`,
    )
    .join("");
  const content = [
    ...art.back.map(serializeNode),
    ...art.body.map(serializeNode),
    eyes,
    ...art.eyeExtras.map(serializeNode),
    ...art.front.map(serializeNode),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg"${serializeAttrs({
    width: size,
    height: size,
    viewBox: CHARACTER_AVATAR_VIEWBOX,
  })}>${content}</svg>`;
}
