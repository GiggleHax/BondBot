/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_UI_LOCALE?: string;
  /** Build id (`YYYYMMDDHHMMSS`) of a production build; empty on the dev server. */
  readonly RAKAZO_BUILD?: string;
  /** Recent parsed release notes embedded from `docs/bondbot/CHANGELOG-BONDBOT.md`. */
  readonly BONDBOT_CHANGELOG?: readonly import("@rakazo/core").BondbotChangelogRelease[];
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.po" {
  export const messages: Record<string, unknown>;
}
