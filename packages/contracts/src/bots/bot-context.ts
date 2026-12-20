import * as z from "zod";

export const BotContextPresetSchema = z.enum(["connected", "isolated", "chat_only"]);
export type BotContextPreset = z.infer<typeof BotContextPresetSchema>;

export const BotContextModeSchema = z.enum(["connected", "isolated", "chat_only", "custom"]);
export type BotContextMode = z.infer<typeof BotContextModeSchema>;

export const AutoCreateModeSchema = z.enum(["auto", "ask", "off"]);
export type AutoCreateMode = z.infer<typeof AutoCreateModeSchema>;

export interface BotContextPolicy {
  contextMode: BotContextMode;
  allowOwnMemory: boolean;
  allowSharedMemory: boolean;
  autoMemoryMode: AutoCreateMode;
  allowOwnSkills: boolean;
  allowSharedSkills: boolean;
  autoSkillMode: AutoCreateMode;
  allowInterBotComms: boolean;
}

export function presetContextPolicy(preset: BotContextPreset): BotContextPolicy {
  if (preset === "isolated") {
    return {
      contextMode: "isolated",
      allowOwnMemory: true,
      allowSharedMemory: false,
      autoMemoryMode: "auto",
      allowOwnSkills: true,
      allowSharedSkills: false,
      autoSkillMode: "auto",
      allowInterBotComms: false,
    };
  }
  if (preset === "chat_only") {
    return {
      contextMode: "chat_only",
      allowOwnMemory: false,
      allowSharedMemory: false,
      autoMemoryMode: "off",
      allowOwnSkills: false,
      allowSharedSkills: false,
      autoSkillMode: "off",
      allowInterBotComms: false,
    };
  }
  return {
    contextMode: "connected",
    allowOwnMemory: true,
    allowSharedMemory: true,
    autoMemoryMode: "auto",
    allowOwnSkills: true,
    allowSharedSkills: true,
    autoSkillMode: "auto",
    allowInterBotComms: true,
  };
}

export function deriveBotContextMode(flags: Omit<BotContextPolicy, "contextMode">): BotContextMode {
  for (const preset of ["connected", "isolated", "chat_only"] as const) {
    const p = presetContextPolicy(preset);
    if (
      flags.allowOwnMemory === p.allowOwnMemory &&
      flags.allowSharedMemory === p.allowSharedMemory &&
      flags.autoMemoryMode === p.autoMemoryMode &&
      flags.allowOwnSkills === p.allowOwnSkills &&
      flags.allowSharedSkills === p.allowSharedSkills &&
      flags.autoSkillMode === p.autoSkillMode &&
      flags.allowInterBotComms === p.allowInterBotComms
    ) {
      return preset;
    }
  }
  return "custom";
}

function parseAutoCreateMode(value: string | null | undefined): AutoCreateMode {
  if (value === "ask" || value === "off") return value;
  return "auto";
}

export function resolveBotContextPolicy(
  bot:
    | {
        contextMode?: string | null;
        allowOwnMemory?: boolean | null;
        allowSharedMemory?: boolean | null;
        autoMemoryMode?: string | null;
        allowOwnSkills?: boolean | null;
        allowSharedSkills?: boolean | null;
        autoSkillMode?: string | null;
        allowInterBotComms?: boolean | null;
        memoryScope?: string | null;
      }
    | null
    | undefined,
): BotContextPolicy {
  if (!bot) return presetContextPolicy("connected");
  if (bot.contextMode === "chat_only") {
    return presetContextPolicy("chat_only");
  }
  const allowOwnMemory = bot.allowOwnMemory ?? true;
  const allowSharedMemory =
    bot.allowSharedMemory !== undefined && bot.allowSharedMemory !== null
      ? bot.allowSharedMemory
      : bot.memoryScope !== "isolated";
  const autoMemoryMode = allowOwnMemory ? parseAutoCreateMode(bot.autoMemoryMode) : "off";
  const allowOwnSkills = bot.allowOwnSkills ?? true;
  const allowSharedSkills = bot.allowSharedSkills ?? true;
  const autoSkillMode = allowOwnSkills ? parseAutoCreateMode(bot.autoSkillMode) : "off";
  const allowInterBotComms = bot.allowInterBotComms ?? true;
  const flags = {
    allowOwnMemory,
    allowSharedMemory: allowOwnMemory && allowSharedMemory,
    autoMemoryMode,
    allowOwnSkills,
    allowSharedSkills,
    autoSkillMode,
    allowInterBotComms,
  };
  return {
    contextMode: deriveBotContextMode(flags),
    ...flags,
  };
}
