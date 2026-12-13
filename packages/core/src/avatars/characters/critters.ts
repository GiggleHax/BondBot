import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { ell, grp, pth, rct, rim } from "./character-drawing.js";

export const critters = {
  mochi: {
    bodyGradientCy: "40%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 58px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M24 46L22 22Q22 16 28 19L45 31Z", { fill: p.shadow }),
        pth("M27 40L26 24L39 33Z", { fill: p.rim, opacity: 0.45 }),
        pth("M76 46L78 22Q78 16 72 19L55 31Z", { fill: p.shadow }),
        pth("M73 40L74 24L61 33Z", { fill: p.rim, opacity: 0.45 }),
      ],
      body: [
        pth("M50 28C70 28 82 40 82 59C82 77 69 87 50 87C31 87 18 77 18 59C18 40 30 28 50 28Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 42C32 34 40 31 49 31"),
      ],
      eyes: { lx: 40.5, rx: 59.5, cy: 58, width: 9.2, height: 15 },
    }),
  },
  pip: {
    bodyGradientCy: "38%",
    headOrigin: "50px 55px",
    eyeOrigin: "50px 52px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth(
          "M29 22Q36 27 50 27Q64 27 71 22Q79 34 80 56C80 76 68 88 50 88C32 88 20 76 20 56Q21 34 29 22Z",
          { fill: bodyFill },
        ),
        ell(50, 72, 19, 12, { fill: p.rim, opacity: 0.22 }),
        rim(uid, "M26 39C28 32 32 29 37 29", 2.2),
      ],
      eyes: { lx: 40, rx: 60, cy: 52, width: 9.4, height: 15 },
      eyeExtras: [
        pth("M46.5 58.5L50 64L53.5 58.5Q50 56.5 46.5 58.5Z", { fill: p.rim, opacity: 0.9 }),
      ],
    }),
  },
  bloop: {
    bodyGradientCy: "40%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 55px",
    build: (uid, p, bodyFill) => ({
      back: [
        grp(
          [
            rct(10, 42, 16, 6.5, { rx: 3.2, transform: "rotate(14 18 45)" }),
            rct(8, 53, 17, 6.5, { rx: 3.2 }),
            rct(11, 64, 15, 6.5, { rx: 3.2, transform: "rotate(-14 18 67)" }),
            rct(74, 42, 16, 6.5, { rx: 3.2, transform: "rotate(-14 82 45)" }),
            rct(75, 53, 17, 6.5, { rx: 3.2 }),
            rct(74, 64, 15, 6.5, { rx: 3.2, transform: "rotate(14 82 67)" }),
          ],
          { fill: p.shadow },
        ),
      ],
      body: [
        pth("M50 28C70 28 80 39 80 56C80 74 69 84 50 84C31 84 20 74 20 56C20 39 30 28 50 28Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 42C32 34 39 31 48 31"),
      ],
      eyes: { lx: 39.5, rx: 60.5, cy: 55, width: 9.2, height: 14.5 },
    }),
  },
  nori: {
    bodyGradientCy: "48%",
    headOrigin: "50px 63px",
    eyeOrigin: "50px 63px",
    build: (uid, p, bodyFill) => ({
      back: [
        rct(33, 10, 14, 36, { rx: 7, fill: p.shadow, transform: "rotate(-6 40 32)" }),
        rct(36.5, 15, 7, 22, {
          rx: 3.5,
          fill: p.rim,
          opacity: 0.4,
          transform: "rotate(-6 40 32)",
        }),
        pth("M55 40C55 24 59 15 67 16C74 17 82 26 79 34C76 39 67 36 62 42Z", { fill: p.shadow }),
      ],
      body: [
        pth("M50 36C69 36 80 46 80 63C80 79 69 89 50 89C31 89 20 79 20 63C20 46 31 36 50 36Z", {
          fill: bodyFill,
        }),
        rim(uid, "M27 50C31 42 38 39 46 39"),
      ],
      eyes: { lx: 41, rx: 59, cy: 63, width: 9, height: 14.5 },
    }),
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
