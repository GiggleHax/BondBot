// Local addition (BondBot): per-bot sound assignment viewer and custom override pickers.
import { Button, OptionSelect } from "@rakazo/ui-web";
import { useEffect } from "react";
import type { BotSoundKind } from "../../../lib/preferences/bot-sound-assignments-pref";
import {
  botSoundAssignmentsPreference,
  botSoundOverridesPreference,
  clearBotSoundOverrides,
  peekBotSoundId,
  provisionBotSounds,
  setBotSoundOverride,
} from "../../../lib/preferences/bot-sound-assignments-pref";
import {
  activeSoundIds,
  disabledChatSoundsPreference,
} from "../../../lib/preferences/chat-sound-selections-pref";
import { soundStylePreference } from "../../../lib/preferences/sound-style-pref";
import { chatSounds } from "../../../lib/sounds/chat-sounds";
import { CUE_BY_KIND, soundOptionsFor, VOICE_BY_KIND } from "../../../lib/sounds/sound-catalog";
import { soundsIn } from "../../../lib/sounds/sound-styles";
import { PanelSection, SettingsCard } from "./bot-settings-sections";

const BOT_SOUND_ROWS: readonly { kind: BotSoundKind; label: string }[] = [
  { kind: "thinking", label: "Thinking" },
  { kind: "typing", label: "Typing" },
  { kind: "attention", label: "Needs attention" },
  { kind: "tools", label: "Tool activity" },
  { kind: "sent", label: "Message sent" },
  { kind: "error", label: "Error" },
];

const AUTO_VALUE = "__auto__";

function previewBotSound(kind: BotSoundKind, optionId: string) {
  if (kind === "thinking" || kind === "typing") {
    const voice = soundsIn(VOICE_BY_KIND[kind], "all").find((entry) => entry.id === optionId);
    if (voice) {
      void chatSounds.previewVoice(kind, voice);
      return;
    }
  }
  const cue = CUE_BY_KIND[kind as keyof typeof CUE_BY_KIND];
  if (cue) void chatSounds.previewCueOption(cue, optionId);
}

/** Per-bot sound pickers showing the bot's assigned sound per action with persistent overrides. */
export function BotSoundsGroup({ ids, botId }: { ids: string; botId: string }) {
  const assignments = botSoundAssignmentsPreference.use();
  const overrides = botSoundOverridesPreference.use();
  const soundStyle = soundStylePreference.use();
  const disabledSounds = disabledChatSoundsPreference.use();

  useEffect(() => {
    provisionBotSounds([botId]);
  }, [botId, soundStyle, disabledSounds]);

  useEffect(() => () => chatSounds.stopPreview(), []);

  const botOverrides = overrides[botId] ?? {};
  const hasOverrides = Object.keys(botOverrides).length > 0;

  return (
    <PanelSection
      label="Sounds"
      action={
        hasOverrides ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="bot-sounds-reset"
            className="px-2 text-caption text-muted-foreground"
            onClick={() => clearBotSoundOverrides(botId)}
          >
            Reset to auto
          </Button>
        ) : null
      }
    >
      <SettingsCard>
        <div data-testid="bot-settings-sounds">
          {BOT_SOUND_ROWS.map((row) => {
            const options = soundOptionsFor(row.kind);
            const activeIds = activeSoundIds(row.kind, soundStyle, disabledSounds);
            const storedAutoId = assignments[botId]?.[row.kind];
            const autoId =
              storedAutoId && activeIds.includes(storedAutoId)
                ? storedAutoId
                : (peekBotSoundId(botId, row.kind, activeIds) ?? options[0]?.id ?? "");
            const autoName = options.find((option) => option.id === autoId)?.name ?? "Default";
            const overrideId = botOverrides[row.kind];
            const value = overrideId ?? AUTO_VALUE;

            return (
              <div
                key={row.kind}
                className="flex min-h-11 items-center justify-between gap-3 py-1.5 text-body text-foreground"
              >
                <label htmlFor={`${ids}-sound-${row.kind}`} className="truncate">
                  {row.label}
                </label>
                <OptionSelect
                  id={`${ids}-sound-${row.kind}`}
                  size="sm"
                  aria-label={`${row.label} sound`}
                  data-testid={`bot-sound-${row.kind}`}
                  className="w-44 shrink-0"
                  value={value}
                  options={[
                    { value: AUTO_VALUE, label: `Auto (${autoName})` },
                    ...options.map((option) => ({ value: option.id, label: option.name })),
                  ]}
                  onValueChange={(next) => {
                    if (next === AUTO_VALUE) {
                      setBotSoundOverride(botId, row.kind, null);
                      if (autoId) previewBotSound(row.kind, autoId);
                      return;
                    }
                    setBotSoundOverride(botId, row.kind, next);
                    previewBotSound(row.kind, next);
                  }}
                />
              </div>
            );
          })}
        </div>
      </SettingsCard>
    </PanelSection>
  );
}
