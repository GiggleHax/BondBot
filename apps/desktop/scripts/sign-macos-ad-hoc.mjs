import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import desktop from "../package.json" with { type: "json" };

const app = process.argv[2];
if (process.platform !== "darwin" || !app?.endsWith(".app")) {
  throw new Error("Usage on macOS: node scripts/sign-macos-ad-hoc.mjs <path-to-app>");
}

// Use electron-builder's locked signer, but bypass its keychain lookup for identity '-'.
const require = createRequire(import.meta.url);
const fromBuilder = createRequire(require.resolve("electron-builder"));
const fromBuilderLib = createRequire(fromBuilder.resolve("app-builder-lib"));
const { signAsync } = fromBuilderLib("@electron/osx-sign");
const appPath = resolve(app);
const desktopDir = fileURLToPath(new URL("../", import.meta.url));
const { entitlements, entitlementsInherit } = desktop.build.mac;

await signAsync({
  app: appPath,
  identity: "-",
  identityValidation: false,
  preAutoEntitlements: false,
  preEmbedProvisioningProfile: false,
  optionsForFile: (file) => ({
    entitlements: resolve(desktopDir, file === appPath ? entitlements : entitlementsInherit),
    hardenedRuntime: true,
    timestamp: "none",
  }),
});
