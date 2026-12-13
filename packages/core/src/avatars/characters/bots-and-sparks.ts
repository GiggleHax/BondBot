import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { cir, pth, rct, rim } from "./character-drawing.js";

export const botsAndSparks = {
  beamo: {
    bodyGradientCy: "28%",
    headOrigin: "50px 55px",
    eyeOrigin: "50px 52px",
    build: (_uid, p, bodyFill) => ({
      back: [rct(48.5, 15, 3, 10, { rx: 1.5, fill: p.deep }), cir(50, 14, 4.2, { fill: p.light })],
      body: [
        rct(17, 23, 66, 62, { rx: 19, fill: bodyFill }),
        rct(24, 32, 52, 40, { rx: 12, fill: "#0d0f15" }),
        pth("M28 36H48", {
          stroke: "#ffffff",
          strokeOpacity: 0.18,
          strokeWidth: 2.2,
          strokeLinecap: "round",
        }),
      ],
      eyes: {
        lx: 41,
        rx: 59,
        cy: 52,
        width: 8.6,
        height: 15,
        ink: p.light,
        glint: true,
        glintInk: "#121318",
        glintOpacity: 0.35,
      },
    }),
  },
  nova: {
    bodyGradientCy: "34%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 51px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth(
          "M50 11C56 11 59 35 65 39C71 43 89 44 89 50C89 56 71 57 65 61C59 65 56 89 50 89C44 89 41 65 35 61C29 57 11 56 11 50C11 44 29 43 35 39C41 35 44 11 50 11Z",
          { fill: bodyFill },
        ),
        rim(uid, "M36 41C42 36 45 27 48 18"),
      ],
      eyes: { lx: 42.5, rx: 57.5, cy: 51, width: 7.4, height: 14 },
    }),
  },
  orbit: {
    bodyGradientCy: "32%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 50px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M12 58C10 49 26 39 48 35C70 31 89 35 91 44", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 5.5,
          strokeLinecap: "round",
        }),
      ],
      body: [cir(50, 50, 27, { fill: bodyFill }), rim(uid, "M31 35C36 28 44 26 52 26")],
      eyes: { lx: 42, rx: 58, cy: 50, width: 8.2, height: 13.5 },
      front: [
        pth("M11 57C14 66 34 68 55 64C76 60 91 50 89 42", {
          fill: "none",
          stroke: p.rim,
          strokeWidth: 4.2,
          strokeLinecap: "round",
          opacity: 0.88,
        }),
      ],
    }),
  },
  pod: {
    bodyGradientCy: "26%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 50px",
    build: (_uid, p, bodyFill) => ({
      body: [
        rct(13, 23, 74, 54, { rx: 27, fill: bodyFill }),
        rct(21, 31, 58, 38, { rx: 19, fill: "#10121a" }),
        pth("M30 37H54", {
          stroke: "#ffffff",
          strokeOpacity: 0.22,
          strokeWidth: 2.4,
          strokeLinecap: "round",
        }),
      ],
      eyes: {
        lx: 40.5,
        rx: 59.5,
        cy: 50,
        width: 9,
        height: 15,
        ink: p.base === "#ffffff" ? "#7dd3fc" : p.light,
        glint: true,
        glintInk: "#121318",
        glintOpacity: 0.4,
      },
    }),
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
