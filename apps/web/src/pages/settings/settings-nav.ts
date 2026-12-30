import { useLingui } from "@lingui/react/macro";
import {
  Brain,
  Building2,
  CloudDownload,
  Cpu,
  CreditCard,
  FlaskConical,
  Gauge,
  Globe,
  KeyRound,
  Layers,
  MessageCircle,
  Mic,
  Monitor,
  MousePointer2,
  Plug,
  Settings,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import type { ComponentType } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import { useDesktopPhoneAccess } from "../../lib/platform/use-desktop-phone-access";
import type { SettingsSection } from "../shell/shell-overlay-url";

export type SettingsNavItem = {
  id: SettingsSection;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** One line under the page title, only where the name alone does not say what the page is for. */
  description?: string;
  keywords?: string[];
};

type SettingsNavGroup = { label: string; items: SettingsNavItem[] };

/** The settings sections this deployment offers, by heading and in nav order; a Space's own page opens from Spaces. */
export function useSettingsNavItems(available: {
  messaging: boolean;
  wallet: boolean;
  computer: boolean;
  vpn: boolean;
  billing: boolean;
  updates: boolean;
  labs: boolean;
}) {
  const { t } = useLingui();
  const { phoneAccess } = useDesktopPhoneAccess();
  const desktop = desktopBridge();
  const live = desktop?.platform === "darwin" || desktop?.platform === "win32";
  const groups: SettingsNavGroup[] = [
    {
      label: t`You`,
      items: [
        { id: "general", label: t`General`, icon: Settings },
        {
          id: "bondbot",
          label: t`Look and sound`,
          icon: Sparkles,
          keywords: ["BondBot", "Themes", "Chat colors", "Sounds", "Effects", "Reasoning"],
          description: t`Themes, colors, effects, sounds and optional features.`,
        },
        { id: "usage", label: t`Usage`, icon: Gauge },
        ...(available.billing
          ? [{ id: "billing" as const, label: t`Billing`, icon: CreditCard }]
          : []),
      ],
    },
    {
      label: t`Bots`,
      items: [
        {
          id: "models",
          label: t`Models`,
          icon: Cpu,
          keywords: [t`Providers`, t`Connections`, t`API key`],
          description: t`Which LLMs your bots use.`,
        },
        {
          id: "voice",
          label: "Voice",
          icon: Mic,
          keywords: ["Voice notes", "Microphone", "Calls", "Speech"],
          description: "Voice notes, calls and the voice your bots speak with.",
        },
        {
          id: "memory",
          label: t`Memory`,
          icon: Brain,
          description: t`What your bots remember between chats.`,
        },
        {
          id: "confirmations",
          label: t`Approvals`,
          icon: ShieldCheck,
          description: t`When bots check with you before acting.`,
        },
      ],
    },
    {
      label: t`Connections`,
      items: [
        {
          id: "integrations",
          label: t`Integrations`,
          icon: Plug,
          description: "Apps your bots can use.",
        },
        ...(available.messaging
          ? [
              {
                id: "messaging" as const,
                label: t`Messaging`,
                icon: MessageCircle,
                description: t`Chat with your bots from other apps.`,
              },
            ]
          : []),
        {
          id: "vault",
          label: t`Vault`,
          icon: KeyRound,
          description: t`Logins and keys your bots can use.`,
        },
        ...(available.wallet
          ? [
              {
                id: "wallet" as const,
                label: t`Wallet`,
                icon: Wallet,
                description: t`Where your bots pay from.`,
              },
            ]
          : []),
      ],
    },
    {
      label: t`Computers`,
      items: [
        ...(available.computer || phoneAccess
          ? [
              {
                id: "computer" as const,
                label: phoneAccess ? t`Computers & phones` : t`Computers`,
                keywords: phoneAccess ? [t`Pair phone`, t`Phone access`] : undefined,
                icon: Monitor,
              },
            ]
          : []),
        ...(available.vpn
          ? [
              {
                id: "vpn" as const,
                label: "VPN",
                icon: Globe,
                keywords: ["WireGuard", "Proxy", "Tunnel"],
                description: "Connect bots to the internet through your own VPN.",
              },
            ]
          : []),
        ...(desktop?.pointAskSettings
          ? [
              {
                id: "live" as const,
                label: live ? t`Live control` : t`Point and Ask`,
                icon: MousePointer2,
                keywords: [
                  t`Point and Ask`,
                  t`Point Ask`,
                  t`Keyboard shortcut`,
                  t`Menu bar`,
                  t`Tray`,
                ],
                description: live
                  ? t`Control apps by voice with Live, or select part of the screen with Point and Ask.`
                  : undefined,
              },
            ]
          : []),
      ],
    },
    {
      label: t`Server`,
      items: [
        {
          id: "spaces",
          label: t`Spaces`,
          icon: Layers,
          description: t`Spaces keep work apart. Bots, chats, memory and computers never cross between them.`,
        },
        { id: "organization", label: t`Organization`, icon: Building2 },
        ...(available.labs ? [{ id: "labs" as const, label: t`Labs`, icon: FlaskConical }] : []),
        ...(available.updates
          ? [{ id: "updates" as const, label: t`Updates`, icon: CloudDownload }]
          : []),
      ],
    },
  ];
  return {
    groups,
    navItems: groups.flatMap((group) => group.items),
    hasPhoneAccess: Boolean(phoneAccess),
  };
}
