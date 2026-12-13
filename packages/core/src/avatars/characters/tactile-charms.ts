import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { cir, pth, rct, rim } from "./character-drawing.js";

export const tactileCharms = {
  prism: {
    bodyGradientCy: "30%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 51px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M50 13Q57 13 64 17L78 26Q85 30 85 38L85 62Q85 70 78 74L64 83Q57 87 50 87Q43 87 36 83L22 74Q15 70 15 62L15 38Q15 30 22 26L36 17Q43 13 50 13Z",
          { fill: bodyFill },
        ),
        pth("M50 14L84 34L50 50L16 34Z", { fill: p.rim, opacity: 0.16 }),
        rim(uid, "M25 30L46 18"),
      ],
      eyes: { lx: 41, rx: 59, cy: 51, width: 8.8, height: 15 },
    }),
  },
  gummy: {
    bodyGradientCy: "34%",
    headOrigin: "50px 54px",
    eyeOrigin: "50px 55px",
    build: (uid, p, bodyFill) => ({
      back: [
        cir(29, 29, 12, { fill: p.shadow }),
        cir(29, 29, 6, { fill: p.rim, opacity: 0.32 }),
        cir(71, 29, 12, { fill: p.shadow }),
        cir(71, 29, 6, { fill: p.rim, opacity: 0.32 }),
      ],
      body: [
        rct(19, 25, 62, 59, { rx: 26, fill: bodyFill }),
        rim(uid, "M28 38C32 30 40 28 49 28", 2.5),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 55, width: 9.2, height: 14.5 },
    }),
  },
  bell: {
    bodyGradientCy: "32%",
    headOrigin: "50px 52px",
    eyeOrigin: "50px 52px",
    build: (uid, p, bodyFill) => ({
      back: [cir(50, 15, 5, { fill: "none", stroke: p.deep, strokeWidth: 3.5 })],
      body: [
        pth(
          "M50 18C66 18 73 30 75 51C77 65 83 72 83 76C83 80 76 82 50 82C24 82 17 80 17 76C17 72 23 65 25 51C27 30 34 18 50 18Z",
          { fill: bodyFill },
        ),
        rim(uid, "M31 35C33 25 40 21 48 21"),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 52, width: 8.8, height: 14.5 },
      front: [cir(50, 86, 5, { fill: p.deep })],
    }),
  },
  acorn: {
    bodyGradientCy: "56%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 61px",
    build: (_uid, p, bodyFill) => ({
      body: [pth("M23 41H77V58C77 77 65 88 50 88C35 88 23 77 23 58Z", { fill: bodyFill })],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        rct(47.5, 13, 5, 9, { rx: 2.5, fill: p.deep }),
        pth("M18 42C20 24 33 19 50 19C67 19 80 24 82 42Q50 48 18 42Z", { fill: p.deep }),
        pth("M26 32C31 24 39 22 49 22", {
          fill: "none",
          stroke: p.rim,
          strokeOpacity: 0.38,
          strokeWidth: 2.3,
          strokeLinecap: "round",
        }),
      ],
    }),
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
