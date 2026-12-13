import type { CharacterBotAvatarSet } from "@rakazo/contracts";
import type { DesignSpec } from "./character-drawing.js";
import { cir, ell, grp, mixHex, pth, rct, skinGradient } from "./character-drawing.js";

export const characterCrew = {
  hoodie: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 52px",
    build: (uid, p, _bodyFill, flat) => {
      const hoodLight = mixHex(p.base, "#232836", 0.82);
      const hoodMid = mixHex(p.base, "#151924", 0.88);
      const hoodDark = "#090b10";
      const hoodFill = flat ? hoodMid : `url(#char-hood-${uid})`;
      return {
        extraGradients: flat
          ? []
          : [
              {
                kind: "radial",
                id: `char-hood-${uid}`,
                cx: "42%",
                cy: "28%",
                r: "74%",
                stops: [
                  { offset: "0%", color: hoodLight },
                  { offset: "55%", color: hoodMid },
                  { offset: "100%", color: hoodDark },
                ],
              },
            ],
        back: [pth("M22 86C24 69 35 64 50 64C65 64 76 69 78 86Z", { fill: hoodMid })],
        body: [
          pth("M50 15C70 15 82 29 82 52C82 68 74 79 50 79C26 79 18 68 18 52C18 29 30 15 50 15Z", {
            fill: hoodFill,
          }),
          ell(50, 52, 22, 20, { fill: "#06070b" }),
          pth("M50 32A22 20 0 1 1 49.9 32Z", {
            fill: "none",
            stroke: p.base,
            strokeOpacity: 0.5,
            strokeWidth: 1.6,
          }),
          pth("M27 32C32 22 41 18 50 18", {
            fill: "none",
            stroke: "#ffffff",
            strokeOpacity: 0.22,
            strokeWidth: 2.4,
            strokeLinecap: "round",
          }),
        ],
        eyes: {
          lx: 41.5,
          rx: 58.5,
          cy: 52,
          width: 8.6,
          height: 14,
          ink: p.light,
          glint: true,
          glintInk: "#121318",
          glintOpacity: 0.35,
        },
        front: [
          pth("M40 73Q39 81 40 86M60 73Q61 81 60 86", {
            fill: "none",
            stroke: "#d4d8e2",
            strokeWidth: 2.2,
            strokeLinecap: "round",
          }),
          rct(38.2, 84, 3.6, 6, { rx: 1.6, fill: p.base }),
          rct(58.2, 84, 3.6, 6, { rx: 1.6, fill: p.base }),
        ],
      };
    },
  },
  lounge: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 45px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f8d4bc", base: "#eab796", shadow: "#c68964" };
      const robe = mixHex(p.base, "#ff7ec2", 0.55);
      const robeShade = mixHex(robe, "#c22b78", 0.42);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "36%")],
        body: [
          pth("M22 50C22 30 33 20 50 20C67 20 78 30 78 50C78 69 67 78 50 78C33 78 22 69 22 50Z", {
            fill: skinFill,
          }),
          pth(
            "M31 28C33 17 41 12 48 11C49 14 52 14 54 11C61 13 67 19 69 28C63 23 57 22 50 22C43 22 37 23 31 28Z",
            { fill: "#1d1a1f" },
          ),
          pth("M26 52C28 69 37 78 50 78C63 78 72 69 74 52C69 57 61 59 50 59C39 59 31 57 26 52Z", {
            fill: "#231e22",
          }),
          pth("M44 62Q50 66 56 62", {
            fill: "none",
            stroke: "#d99a78",
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
        eyes: {
          lx: 40,
          rx: 60,
          cy: 45,
          width: 7.8,
          height: 11.5,
          ink: "#16141a",
          glint: true,
          glintInk: "#ffffff",
          glintOpacity: 0.45,
        },
        front: [
          grp([
            pth("M27 38H47V46C47 50 42 52 37 52C31 52 27 49 27 45Z", {
              fill: "#0f1117",
              fillOpacity: 0.52,
              stroke: "#18181f",
              strokeWidth: 2.2,
            }),
            pth("M53 38H73V45C73 49 69 52 63 52C58 52 53 50 53 46Z", {
              fill: "#0f1117",
              fillOpacity: 0.52,
              stroke: "#18181f",
              strokeWidth: 2.2,
            }),
            pth("M47 41H53", { stroke: "#18181f", strokeWidth: 2.2 }),
            pth("M30 41L36 47M56 41L62 47", {
              stroke: "#ffffff",
              strokeOpacity: 0.32,
              strokeWidth: 1.6,
              strokeLinecap: "round",
            }),
          ]),
          pth("M18 89C19 72 28 64 38 62L50 79L62 62C72 64 81 72 82 89Z", { fill: robe }),
          pth("M34 63L50 84L44 89L28 68Z", { fill: robeShade }),
          pth("M66 63L50 84L56 89L72 68Z", { fill: robeShade }),
          cir(29, 80, 2.6, { fill: "#ff4081" }),
          cir(71, 79, 2.6, { fill: "#ff4081" }),
          cir(37, 74, 1.8, { fill: "#fff2f8" }),
          cir(64, 84, 1.8, { fill: "#fff2f8" }),
          rct(26, 83, 48, 4.5, { rx: 2.2, fill: robeShade }),
        ],
      };
    },
  },
  prof: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 46px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f6cfb5", base: "#e4ad8b", shadow: "#be805c" };
      const blazer = mixHex(p.base, "#c19a6b", 0.65);
      const blazerShade = mixHex(blazer, "#5e4327", 0.45);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "32%")],
        body: [
          pth("M23 48C23 27 34 18 50 18C66 18 77 27 77 48C77 67 66 76 50 76C34 76 23 67 23 48Z", {
            fill: skinFill,
          }),
          pth(
            "M22 44C21 24 34 14 50 14C66 14 79 24 78 44C73 33 65 29 53 29C44 29 37 32 30 35C27 38 24 41 22 44Z",
            { fill: "#2b211c" },
          ),
          pth("M26 51C28 67 37 76 50 76C63 76 72 67 74 51C68 57 60 59 50 59C40 59 32 57 26 51Z", {
            fill: "#2b211c",
          }),
          pth("M45 62Q50 64 55 62", {
            fill: "none",
            stroke: "#d99c7a",
            strokeWidth: 1.8,
            strokeLinecap: "round",
          }),
        ],
        eyes: { lx: 40.5, rx: 59.5, cy: 46, width: 7.8, height: 12.5, ink: "#1a1412" },
        front: [
          pth("M18 89C19 72 28 64 38 62L50 86L62 62C72 64 81 72 82 89Z", { fill: blazer }),
          pth("M39 63L50 85L61 63Z", { fill: "#e5e7eb" }),
          pth("M47.5 67H52.5L54 84L50 88L46 84Z", { fill: "#2d3345" }),
          pth("M47 73L53 71M46.5 79L53.5 77", { stroke: "#9ca3af", strokeWidth: 1.5 }),
          pth("M38 62L46 79L35 76Z", { fill: blazerShade }),
          pth("M62 62L54 79L65 76Z", { fill: blazerShade }),
        ],
      };
    },
  },
  smiler: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 48px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#ffe0c8", base: "#f5c29e", shadow: "#cf926c" };
      const shirt = mixHex(p.base, "#f8fafc", 0.72);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "34%")],
        body: [
          pth("M22 50C22 28 34 18 50 18C66 18 78 28 78 50C78 69 66 79 50 79C34 79 22 69 22 50Z", {
            fill: skinFill,
          }),
          pth(
            "M21 44C21 22 35 13 52 13C68 13 80 24 79 45C73 34 65 29 53 28C43 27 33 32 27 38C25 40 23 42 21 44Z",
            { fill: "#241c17" },
          ),
          ell(32, 56, 5, 2.8, { fill: "#ff7d8a", opacity: 0.32 }),
          ell(68, 56, 5, 2.8, { fill: "#ff7d8a", opacity: 0.32 }),
        ],
        eyes: { lx: 40, rx: 60, cy: 48, width: 8.4, height: 13.5, ink: "#191513" },
        eyeExtras: [
          pth("M41 60Q50 68 59 60", {
            fill: "none",
            stroke: "#8a4d3f",
            strokeWidth: 2.8,
            strokeLinecap: "round",
          }),
        ],
        front: [
          pth("M21 89C23 76 32 71 42 70L50 79L58 70C68 71 77 76 79 89Z", { fill: shirt }),
          pth("M40 70L50 81L44 83L35 73Z", { fill: "#ffffff" }),
          pth("M60 70L50 81L56 83L65 73Z", { fill: "#ffffff" }),
        ],
      };
    },
  },
  bandit: {
    headOrigin: "50px 54px",
    eyeOrigin: "50px 44px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f2c6a8", base: "#dc9f7a", shadow: "#b4734f" };
      const badge = mixHex(p.base, "#ff781c", 0.55);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "32%")],
        body: [
          pth("M23 49C23 28 34 18 50 18C66 18 77 28 77 49C77 67 66 77 50 77C34 77 23 67 23 49Z", {
            fill: skinFill,
          }),
          pth("M24 38C24 22 35 14 50 14C65 14 76 22 76 38C69 27 60 25 50 25C40 25 31 27 24 38Z", {
            fill: "#232226",
          }),
        ],
        eyes: {
          lx: 40,
          rx: 60,
          cy: 43.5,
          width: 7.8,
          height: 11,
          ink: p.light,
          glint: true,
          glintInk: "#121318",
          glintOpacity: 0.5,
        },
        front: [
          grp([
            rct(25, 36, 22, 14, {
              rx: 4.5,
              fill: "#090b10",
              fillOpacity: 0.6,
              stroke: "#181a22",
              strokeWidth: 2,
            }),
            rct(53, 36, 22, 14, {
              rx: 4.5,
              fill: "#090b10",
              fillOpacity: 0.6,
              stroke: "#181a22",
              strokeWidth: 2,
            }),
            rct(46, 38.5, 8, 3, { fill: "#181a22" }),
            pth("M29 39L35 46M57 39L63 46", {
              stroke: "#ffffff",
              strokeOpacity: 0.3,
              strokeWidth: 1.6,
              strokeLinecap: "round",
            }),
          ]),
          pth("M18 89C19 72 28 65 37 63L50 86L63 63C72 65 81 72 82 89Z", { fill: "#171920" }),
          pth("M33 63L45 81L31 79Z", { fill: "#272b36" }),
          pth("M67 63L55 81L69 79Z", { fill: "#272b36" }),
          pth("M24 53Q50 47 76 53L68 74L50 87L32 74Z", { fill: "#4b515e" }),
          cir(50, 65, 8.5, { fill: "#2b303a" }),
          pth("M41.5 65A8.5 8.5 0 0 1 58.5 65L55 65V61.5L50 66.5L45 61.5V65Z", { fill: badge }),
        ],
      };
    },
  },
  redhat: {
    headOrigin: "50px 56px",
    eyeOrigin: "50px 50px",
    build: (uid, p, _bodyFill, flat) => {
      const skin = { light: "#f7d1b7", base: "#e5ae8c", shadow: "#be815d" };
      const hat = mixHex(p.base, "#b91c2c", 0.55);
      const hatDark = mixHex(hat, "#4a0810", 0.55);
      const shirt = mixHex(p.base, "#dc2638", 0.55);
      const skinFill = flat ? skin.base : `url(#char-skin-${uid})`;
      return {
        extraGradients: flat ? [] : [skinGradient(uid, skin, "38%")],
        body: [
          pth("M23 51C23 33 34 25 50 25C66 25 77 33 77 51C77 69 66 78 50 78C34 78 23 69 23 51Z", {
            fill: skinFill,
          }),
          pth("M25 52C27 68 37 78 50 78C63 78 73 68 75 52C69 59 61 61 50 61C39 61 31 59 25 52Z", {
            fill: "#231814",
          }),
          pth("M44 65Q50 68 56 65", {
            fill: "none",
            stroke: "#e2a684",
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
        eyes: { lx: 40.5, rx: 59.5, cy: 50, width: 8, height: 12.5, ink: "#191310" },
        eyeExtras: [
          pth("M34 40Q40 37 46 40M54 40Q60 37 66 40", {
            fill: "none",
            stroke: "#1d1411",
            strokeWidth: 3.6,
            strokeLinecap: "round",
          }),
        ],
        front: [
          pth("M21 89C22 76 31 70 42 69L50 78L58 69C69 70 78 76 79 89Z", { fill: shirt }),
          pth("M41 69L50 81L44 82L36 72Z", { fill: hat }),
          pth("M59 69L50 81L56 82L64 72Z", { fill: hat }),
          pth("M29 31L34 15Q42 12 50 15Q58 12 66 15L71 31Z", { fill: hat }),
          pth("M28 27H72V31H28Z", { fill: hatDark }),
          ell(50, 31, 34, 6.2, { fill: hat }),
          pth("M32 21C35 16 42 15 49 16", {
            fill: "none",
            stroke: "#ffffff",
            strokeOpacity: 0.22,
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ],
      };
    },
  },
} satisfies Partial<Record<CharacterBotAvatarSet, DesignSpec>>;
