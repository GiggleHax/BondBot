import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { cir, ell, grp, pth, rct, rim } from "./character-drawing.js";

export const funAndPlayful = {
  wizard: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 61px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth("M22 58C22 40 34 32 50 32C66 32 78 40 78 58C78 77 67 88 50 88C33 88 22 77 22 58Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 48C32 40 39 36 48 36"),
      ],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        pth("M27 38L44 12Q51 11 58 18L73 38Z", { fill: p.deep }),
        pth("M29 34H71L73 38H27Z", { fill: "#fbbf24" }),
        ell(50, 38.5, 33, 6.2, { fill: p.deep }),
        cir(52, 24, 2.6, { fill: "#fde68a" }),
      ],
    }),
  },
  beats: {
    bodyGradientCy: "36%",
    headOrigin: "50px 56px",
    eyeOrigin: "50px 56px",
    build: (uid, p, bodyFill) => ({
      back: [
        pth("M21 54C21 28 33 17 50 17C67 17 79 28 79 54", {
          fill: "none",
          stroke: p.deep,
          strokeWidth: 6.5,
          strokeLinecap: "round",
        }),
      ],
      body: [
        pth("M50 26C69 26 78 38 78 56C78 75 67 86 50 86C33 86 22 75 22 56C22 38 31 26 50 26Z", {
          fill: bodyFill,
        }),
        rim(uid, "M29 40C33 32 41 29 49 29"),
      ],
      eyes: { lx: 41.5, rx: 58.5, cy: 56, width: 8.8, height: 14.5 },
      front: [
        rct(13, 44, 11, 23, { rx: 5.5, fill: p.deep }),
        rct(15.5, 48, 4, 15, { rx: 2, fill: p.light }),
        rct(76, 44, 11, 23, { rx: 5.5, fill: p.deep }),
        rct(80.5, 48, 4, 15, { rx: 2, fill: p.light }),
      ],
    }),
  },
  chef: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 61px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth("M23 58C23 41 34 34 50 34C66 34 77 41 77 58C77 77 66 87 50 87C34 87 23 77 23 58Z", {
          fill: bodyFill,
        }),
        rim(uid, "M29 47C33 40 40 37 48 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 61, width: 9, height: 14.5 },
      front: [
        pth(
          "M31 38L29 29C22 28 20 19 27 16C31 11 39 11 43 14C47 10 53 10 57 14C61 11 69 11 73 16C80 19 78 28 71 29L69 38Z",
          { fill: "#f8fafc" },
        ),
        rct(30, 34, 40, 6, { rx: 3, fill: "#e2e8f0" }),
      ],
    }),
  },
  snooze: {
    bodyGradientCy: "44%",
    headOrigin: "50px 60px",
    eyeOrigin: "50px 62px",
    build: (uid, p, bodyFill) => ({
      body: [
        pth("M22 59C22 41 34 33 50 33C66 33 78 41 78 59C78 77 67 88 50 88C33 88 22 77 22 59Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 47C32 40 39 37 48 37"),
      ],
      eyes: { lx: 41, rx: 59, cy: 62, width: 9.2, height: 11 },
      front: [
        pth("M24 44C27 25 40 16 56 17C69 18 79 28 84 42C79 44 74 42 71 39C62 41 37 43 24 44Z", {
          fill: p.deep,
        }),
        ell(48, 41, 26, 5.5, { fill: p.rim, opacity: 0.88 }),
        cir(84, 44, 6, { fill: p.rim }),
      ],
    }),
  },
  crown: {
    bodyGradientCy: "40%",
    headOrigin: "50px 58px",
    eyeOrigin: "50px 58px",
    build: (uid, _p, bodyFill) => ({
      body: [
        pth("M50 31C70 31 80 42 80 59C80 77 69 88 50 88C31 88 20 77 20 59C20 42 30 31 50 31Z", {
          fill: bodyFill,
        }),
        rim(uid, "M28 44C32 37 39 34 48 34"),
      ],
      eyes: { lx: 41, rx: 59, cy: 58, width: 9.2, height: 15 },
      front: [
        grp(
          [
            pth("M31 32L28 16L41 24L50 13L59 24L72 16L69 32Z", {
              fill: "#fbbf24",
              stroke: "#d97706",
              strokeWidth: 1.4,
              strokeLinejoin: "round",
            }),
            cir(50, 25, 2.2, { fill: "#fffbeb" }),
          ],
          { transform: "rotate(-7 50 28)" },
        ),
      ],
    }),
  },
  specs: {
    bodyGradientCy: "34%",
    headOrigin: "50px 50px",
    eyeOrigin: "50px 47px",
    build: (uid, p, bodyFill) => {
      const bow = p.base === "#ffffff" ? "#a97efe" : p.deep;
      return {
        body: [
          pth("M50 17C70 17 80 29 80 48C80 67 68 78 50 78C32 78 20 67 20 48C20 29 30 17 50 17Z", {
            fill: bodyFill,
          }),
          rim(uid, "M27 32C32 23 40 20 49 20"),
        ],
        eyes: { lx: 38.5, rx: 61.5, cy: 47, width: 8.6, height: 14 },
        front: [
          grp(
            [
              cir(38.5, 47, 11.5, { fill: "#ffffff", fillOpacity: 0.12 }),
              cir(61.5, 47, 11.5, { fill: "#ffffff", fillOpacity: 0.12 }),
              pth("M49.5 47H50.5", { strokeLinecap: "round" }),
            ],
            { fill: "none", stroke: p.eyeInk, strokeWidth: 2.4 },
          ),
          pth("M50 78L40 72V84ZM50 78L60 72V84Z", { fill: bow }),
          cir(50, 78, 3, { fill: p.base === "#ffffff" ? "#7c3aed" : p.light }),
        ],
      };
    },
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
