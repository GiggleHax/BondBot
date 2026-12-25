import { useLingui } from "@lingui/react/macro";
import { useListSearch } from "@rakazo/chat-ui/hooks";
import type { LabFeature } from "@rakazo/contracts";
import { labCopy } from "@rakazo/i18n/workspace-apps";
import { useEffect, useRef, useState } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import { useEventListener } from "../../lib/use-event-listener";
import type { SettingsSection } from "../shell/shell-overlay-url";
import type { SettingsNavItem } from "./settings-nav";

type Result = { item: SettingsNavItem; label?: string; keywords?: string[] };

export function useSettingsSearch(
  items: SettingsNavItem[],
  labs: readonly LabFeature[],
  local: boolean,
  section: SettingsSection,
  showServerAdmin: boolean,
) {
  const { t } = useLingui();
  const desktop = desktopBridge();
  const copy = labCopy();
  const sections: Result[] = items.map((item) => ({ item, keywords: item.keywords }));
  const results = sections.flatMap(({ item, keywords }) => {
    const rows: Result[] = [{ item, keywords }];
    const add = (label: string, ...terms: string[]) => rows.push({ item, label, keywords: terms });
    switch (item.id) {
      case "general":
        add(t`Account`, t`Name`, t`Email`);
        if (showServerAdmin) add(t`Server admin`, t`Set up admin`);
        add(t`Appearance`, t`Theme`, t`Dark mode`);
        add(t`Sidebar density`, t`Compact`, t`Comfortable`);
        if (desktop?.appIcon) add(t`App icon`);
        add(t`Bot style`, t`Avatar`);
        add(t`Language`);
        add(t`Timezone`);
        add(t`Chat`);
        add(t`Send with Enter`);
        add(t`Model picker in chat`);
        add(t`Short replies in new chats`, t`Short texts`);
        add(t`Stream replies`);
        add(t`Show tool activity and thinking`);
        add(t`Load web images automatically`);
        if (desktop) add(t`Notifications`, t`Notification sounds`);
        add(t`Security`, t`Password`, t`Passkeys`);
        add(t`Data`, t`Import`, t`Export`);
        break;
      case "bondbot": {
        const inAndroidApp = typeof window !== "undefined" && "BondBotNative" in window;
        add(
          "Theme",
          "appearance",
          "dark",
          "corrupted",
          "void",
          "abyss",
          "neon",
          "proton",
          "mail",
          "whatsapp",
          "animated",
        );
        add(
          "Chat colors",
          "human",
          "bot",
          "bubble",
          "text",
          "background",
          "custom",
          "telegram",
          "imessage",
          "whatsapp",
          "preview",
        );
        add(
          "Syntax & tool colors",
          "colours",
          "spectrum",
          "pastel",
          "neon",
          "tactical",
          "cobalt",
          "ember",
          "matrix",
          "proton",
          "mail",
          "monokai",
          "ebony",
          "whatsapp",
        );
        add("Font", "typeface", "mono", "serif");
        add("Text size", "font", "bigger", "smaller", "zoom");
        add(
          "Turn all off",
          "turn all on",
          "master",
          "toggle",
          "all features",
          "effects",
          "enable",
          "disable",
        );
        add("Multiview", "workspace", "multi view", "tiles", "grid", "drag");
        add("Docked screen", "screen", "docked", "above chat", "split view", "monitor", "dock");
        add("Connection bars", "signal", "bars", "ping", "status", "latency", "offline");
        add("Session usage", "token count", "estimated cost", "header");
        add("Server stats", "sidebar", "cpu", "ram", "memory", "ping", "host");
        add("Connect apps button", "integrations", "sidebar", "footer", "logos");
        add("Stop all", "button", "halt", "cancel", "running bots");
        add("Voice notes", "recorder", "tap", "hold to talk", "mic", "audio", "record");
        if (!inAndroidApp) add("Large uploads", "big file", "upload", "10 gib", "chunk", "video");
        add("Timezone prompt", "time zone", "switch", "ask", "device clock");
        add("Show reasoning", "thinking", "thoughts");
        add("Typing effect", "typewriter", "animation", "burst");
        add("Fold long messages", "sent", "collapse", "show more");
        add("Model switch wave", "model change", "animation", "pixel", "effect");
        add("Screen backdrop", "neuron", "dots", "computer", "bars");
        add("Theme animation", "motion", "pixel", "backdrop", "corrupted", "void", "abyss");
        add("Live work updates", "stream", "progress bubbles", "steps");
        add("Play sounds while bots work", "notification sounds", "alert", "audio", "preview");
        add("Sound style", "retro computer", "retroquake", "quake", "sound set");
        add("You typing", "key press", "keyboard", "keystroke", "sound", "preview");
        add("Message sent", "sound", "audio", "preview");
        add("Bot thinking", "sound", "preview");
        add("Bot typing", "sound", "preview");
        add("Tool activity", "working", "sound", "preview");
        add("Needs attention", "alert", "sound", "preview");
        add("Error", "alert", "sound", "preview");
        if (inAndroidApp) {
          add("BondBot app", "version", "check for updates", "apk");
          add("Check for updates", "version", "update", "apk");
        }
        break;
      }
      case "models":
        add(t`Main model`, "llm");
        add(t`Approval model`, "llm");
        add(t`Computer-use model`, "llm", "screen");
        break;
      case "confirmations":
        add(t`Mode`, t`Approval mode`, t`Permissions`);
        break;
      case "organization":
        add(t`Members`, t`Invite`);
        break;
      case "computer":
        if (local) add(t`Let bots use this computer`, t`Computer access`);
        add(t`Your devices`);
        break;
      case "vpn":
        add("WireGuard files", "upload", "vpn", "tunnel", "profile", "config");
        break;
      case "voice":
        add("Voice notes", "record", "audio");
        add("Microphone", "mic", "headset", "bluetooth", "input");
        add(t`Provider`, t`Live voice`, t`Voice provider`);
        add(t`Speech model`, "transcription", "whisper");
        add(t`Detect call language automatically`);
        break;
      case "usage":
        add(t`Date range`, "cost", "spend");
        break;
      case "labs":
        for (const feature of labs) add(copy[feature].title, copy[feature].description);
        break;
    }
    return rows;
  });
  const { query, setQuery, visible } = useListSearch(results, {
    text: ({ item, label, keywords }) => [
      label ?? item.label,
      label ? undefined : item.description,
      ...(keywords ?? []),
    ],
  });
  const active = Boolean(query.trim());
  const searchInput = useRef<HTMLInputElement>(null);
  const [jump, setJump] = useState<{ id: SettingsSection; label?: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEventListener(jump ? document : null, "focusin", () => setJump(null));
  useEffect(() => {
    const body = scrollRef.current;
    if (!jump || jump.id !== section || !body) return;
    if (active) {
      setJump(null);
      return;
    }
    body.scrollTop = 0;
    if (!jump.label) {
      setJump(null);
      return;
    }
    const reveal = () => {
      const label = Array.from(body.querySelectorAll<HTMLElement>("[data-setting-label]")).find(
        (element) =>
          element.dataset.settingLabel === jump.label || element.textContent?.trim() === jump.label,
      );
      const target = label?.closest<HTMLElement>('[data-slot="settings-row"],section');
      if (!target) return false;
      target.scrollIntoView?.({ block: "center" });
      target
        .querySelector<HTMLElement>("button:not(:disabled),input:not(:disabled),a[href]")
        ?.focus({ preventScroll: true });
      setJump(null);
      return true;
    };
    // Desktop preferences can arrive after the section has mounted.
    if (reveal()) return;
    const observer = new MutationObserver(() => {
      if (reveal()) observer.disconnect();
    });
    observer.observe(body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [active, jump, section]);

  function select(id: SettingsSection, label?: string) {
    setJump(active ? { id, label } : null);
    setQuery("");
  }
  return {
    query,
    setQuery,
    active,
    visible: active ? visible : sections,
    select,
    scrollRef,
    searchInput,
  };
}
