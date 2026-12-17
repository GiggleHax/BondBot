import type { I18n } from "@lingui/core";
import { i18n } from "@lingui/core";
import type { IdentityLabels } from "@rakazo/core";

const messages = {
  bot: /* i18n */ { id: "Bot", message: "Bot" },
  group: /* i18n */ { id: "Group", message: "Group" },
  space: /* i18n */ { id: "Space", message: "Space" },
  chats: /* i18n */ { id: "Chats", message: "Chats" },
  routine: /* i18n */ { id: "Routine", message: "Routine" },
  member: /* i18n */ { id: "Member", message: "Member" },
  subagent: /* i18n */ { id: "subagent", message: "subagent" },
  owner: /* i18n */ { id: "Owner", message: "Owner" },
} as const;

function label(lingui: I18n, descriptor: { id: string; message: string }): string {
  return lingui.locale ? lingui._(descriptor) : descriptor.message;
}

/** Fallback labels for chat identities, safe even when no Lingui locale is active yet. */
export function identityLabels(lingui: I18n = i18n): IdentityLabels {
  return {
    bot: label(lingui, messages.bot),
    group: label(lingui, messages.group),
    space: label(lingui, messages.space),
    chats: label(lingui, messages.chats),
    routine: label(lingui, messages.routine),
    member: label(lingui, messages.member),
    subagent: label(lingui, messages.subagent),
    owner: label(lingui, messages.owner),
  };
}
