import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { ell, pth, rim } from "./character-drawing.js";

export const spiritsAndBlobs = {
  wisp: {
    bodyGradientCy: "44%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 59px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M50 12C57 24 79 38 79 60C79 79 67 89 50 89C33 89 21 79 21 60C21 43 35 32 41 21C44 26 47 20 50 12Z",
          { fill: bodyFill },
        ),
        ell(50, 64, 18, 15, { fill: p.rim, opacity: 0.16 }),
        rim(uid, "M31 44C34 32 42 25 49 18"),
      ],
      eyes: { lx: 41, rx: 59, cy: 59, width: 9.2, height: 14.5 },
    }),
  },
  sprout: {
    bodyGradientCy: "40%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 60px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M50 37Q50 26 47 21", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 3.2,
          strokeLinecap: "round",
        }),
        pth("M48 25C36 16 26 21 29 29C32 36 44 33 48 25Z", { fill: p.light }),
        pth("M49 23C59 12 72 15 69 24C66 32 54 30 49 23Z", { fill: p.base }),
      ],
      body: [
        pth("M50 34C71 34 83 45 83 61C83 78 70 88 50 88C30 88 17 78 17 61C17 45 29 34 50 34Z", {
          fill: bodyFill,
        }),
        rim(uid, "M25 48C29 40 37 37 46 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 60, width: 9, height: 14.5 },
    }),
  },
  puff: {
    bodyGradientCy: "36%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 58px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M31 82C19 82 12 73 13 62C14 53 20 47 28 45C29 31 40 21 53 22C65 23 74 32 75 45C83 47 88 55 87 64C86 74 78 82 67 82Z",
          { fill: bodyFill },
        ),
        rim(uid, "M33 37C37 28 45 25 54 25", 2.5),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 58, width: 8.8, height: 14 },
    }),
  },
  mallow: {
    bodyGradientCy: "32%",
    headOrigin: "50px 54px",
    eyeOrigin: "50px 52px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M21 56C21 28 33 17 50 17C67 17 79 28 79 56L79 79C79 84 73 87 68 83C64 79 60 79 56 83C52 87 48 87 44 83C40 79 36 79 32 83C27 87 21 84 21 79Z",
          { fill: bodyFill },
        ),
        rim(uid, "M28 36C31 26 39 21 49 20", 2.5),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 52, width: 9.6, height: 15.5 },
    }),
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
