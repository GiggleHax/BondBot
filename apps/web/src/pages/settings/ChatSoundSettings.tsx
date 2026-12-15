// Local addition (BondBot): sound toggles with direct audition/preview buttons for every sound.
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { Button, Label, OptionSelect, Switch } from "@rakazo/ui-web";
import { Play, Square, Volume2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { attentionSoundPreference } from "../../lib/preferences/attention-sound-pref";
import { useAccountChatPreferences } from "../../lib/preferences/chat-preferences";
import type { ChatSoundKind } from "../../lib/preferences/chat-sound-mutes-pref";
import {
  mutedChatSoundsPreference,
  setChatSoundMuted,
} from "../../lib/preferences/chat-sound-mutes-pref";
import { soundStylePreference } from "../../lib/preferences/sound-style-pref";
import { ATTENTION_SOUNDS } from "../../lib/sounds/attention-sounds";
import type { ChatSoundCue } from "../../lib/sounds/chat-sound-events";
import { chatSounds } from "../../lib/sounds/chat-sounds";
import type { StyledSounds } from "../../lib/sounds/sound-styles";
import { SOUND_STYLES, soundsIn } from "../../lib/sounds/sound-styles";
import type { TickVoice } from "../../lib/sounds/tick-voices";
import { KEY_VOICES, THINKING_VOICES, TYPING_VOICES } from "../../lib/sounds/tick-voices";

type VoiceKind = "keys" | "thinking" | "typing";
type CueRow = {
  kind: Exclude<ChatSoundKind, VoiceKind>;
  preview: () => Promise<number>;
  label: string;
  description: string;
};

const cue = (name: ChatSoundCue) => () => chatSounds.previewCue(name);

const CUE_ROWS: readonly CueRow[] = [
  {
    kind: "sent",
    preview: cue("sent"),
    label: "Message sent",
    description: "Soft sound when you send a message.",
  },
  {
    kind: "tools",
    preview: cue("working"),
    label: "Tool activity",
    description: "Subtle sound when a bot runs a tool.",
  },
  {
    kind: "attention",
    preview: cue("attention"),
    label: "Needs attention",
    description: "Plays when a bot asks a question or needs approval.",
  },
  {
    kind: "error",
    preview: cue("error"),
    label: "Error",
    description: "Distinct alert tone when a run fails.",
  },
];

type VoiceRow = {
  kind: VoiceKind;
  label: string;
  description: string;
  voices: StyledSounds<TickVoice>;
};

const VOICE_ROWS: readonly VoiceRow[] = [
  {
    kind: "keys",
    label: "You typing",
    description: "Soft sound on each key you press in the message box.",
    voices: KEY_VOICES,
  },
  {
    kind: "thinking",
    label: "Bot thinking",
    description: "Quiet pulse while a bot reasons. The voice changes as it goes.",
    voices: THINKING_VOICES,
  },
  {
    kind: "typing",
    label: "Bot typing",
    description: "Soft patter while a bot writes its reply. The voice changes as it goes.",
    voices: TYPING_VOICES,
  },
];

const STYLE_OPTIONS = SOUND_STYLES.map(({ id, name }) => ({ value: id, label: name }));
const ATTENTION_OPTIONS = ATTENTION_SOUNDS.map(({ id, name }) => ({ value: id, label: name }));

function PreviewButton({
  id,
  label,
  playingId,
  onPlay,
  compact = false,
}: {
  id: string;
  label: string;
  playingId: string | null;
  onPlay: () => void;
  compact?: boolean;
}) {
  const active = playingId === id;
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "outline"}
      size={compact ? "xs" : "sm"}
      data-testid={`sound-preview-${id}`}
      aria-label={active ? `Stop ${label} preview` : `Play ${label} preview`}
      aria-pressed={active}
      onClick={onPlay}
      className="gap-1.5"
    >
      {active ? (
        <Square className="size-3 fill-current" aria-hidden="true" />
      ) : (
        <Play className="size-3 fill-current" aria-hidden="true" />
      )}
      <span>{active ? "Stop" : compact ? label : "Play"}</span>
    </Button>
  );
}

/** Master sound toggle plus per-sound switches and live preview buttons. */
export function ChatSoundSettings() {
  const { chatPreferences, isLoading, chatSave } = useAccountChatPreferences();
  const muted = mutedChatSoundsPreference.use();
  const attentionSound = attentionSoundPreference.use();
  const soundStyle = soundStylePreference.use();
  const masterOn = Boolean(chatPreferences?.notificationSounds);
  const masterAvailable = chatPreferences?.notificationSounds !== undefined;
  const masterId = useId();
  const rowId = useId();
  const [playing, setPlaying] = useState<{
    id: string;
    untilMs: number | null;
    seq: number;
  } | null>(null);
  const playingId = playing?.id ?? null;

  useTimeout(() => setPlaying(null), playing?.untilMs ?? null, playing?.seq);

  useEffect(() => () => chatSounds.stopPreview(), []);

  function audition(id: string, play: () => Promise<number>) {
    if (playingId === id) {
      chatSounds.stopPreview();
      setPlaying(null);
      return;
    }
    startPreview(id, play);
  }

  function startPreview(id: string, play: () => Promise<number>) {
    const seq = (playing?.seq ?? 0) + 1;
    setPlaying({ id, untilMs: null, seq });
    void play()
      .then((durationMs) => {
        setPlaying((current) => {
          if (!current || current.seq !== seq) return current;
          return durationMs > 0 ? { id, untilMs: durationMs, seq } : null;
        });
      })
      .catch(() => {
        setPlaying((current) => (current?.seq === seq ? null : current));
      });
  }

  return (
    <SettingsGroup title="Sounds" data-testid="bondbot-sounds-settings">
      {masterAvailable ? (
        <SettingsRow
          label={
            <Label htmlFor={masterId} className="text-body font-normal text-foreground">
              Play sounds while bots work
            </Label>
          }
          description="Turn all chat and alert sounds on or off for your account. Preview any sound below before enabling it."
          control={
            <Switch
              id={masterId}
              data-testid="chat-sounds-master-toggle"
              checked={masterOn}
              disabled={chatSave.pending || isLoading}
              onCheckedChange={(notificationSounds) => chatSave.run({ notificationSounds })}
            />
          }
        />
      ) : null}

      <SettingsRow
        label="Sound style"
        description="The sounds you hear for sending, typing, thinking and tools on this device."
        control={
          <OptionSelect
            size="sm"
            aria-label="Sound style"
            data-testid="sound-style-picker"
            className="w-44"
            value={soundStyle}
            options={STYLE_OPTIONS}
            onValueChange={(id) => {
              soundStylePreference.set(id);
              startPreview("sent", cue("sent"));
            }}
          />
        }
      />

      {CUE_ROWS.map((row) => {
        const enabled = !muted.includes(row.kind);
        return (
          <SettingsRow
            key={row.kind}
            label={
              <Label
                htmlFor={`${rowId}-${row.kind}`}
                className="text-body font-normal text-foreground"
              >
                {row.label}
              </Label>
            }
            description={row.description}
            control={
              <div className="flex items-center gap-2.5">
                <PreviewButton
                  id={row.kind}
                  label={row.label}
                  playingId={playingId}
                  onPlay={() => audition(row.kind, row.preview)}
                />
                <Switch
                  id={`${rowId}-${row.kind}`}
                  data-testid={`chat-sound-${row.kind}`}
                  checked={enabled}
                  onCheckedChange={(checked) => setChatSoundMuted(row.kind, !checked)}
                />
              </div>
            }
          >
            {row.kind === "attention" ? (
              <OptionSelect
                size="sm"
                aria-label="Needs attention sound"
                data-testid="attention-sound-picker"
                className="mt-2.5 w-52"
                value={attentionSound}
                options={ATTENTION_OPTIONS}
                onValueChange={(id) => {
                  attentionSoundPreference.set(id);
                  startPreview(row.kind, row.preview);
                }}
              />
            ) : null}
          </SettingsRow>
        );
      })}

      {VOICE_ROWS.map(({ kind, label, description, voices }) => (
        <SettingsRow
          key={kind}
          label={
            <Label htmlFor={`${rowId}-${kind}`} className="text-body font-normal text-foreground">
              {label}
            </Label>
          }
          description={description}
          control={
            <Switch
              id={`${rowId}-${kind}`}
              data-testid={`chat-sound-${kind}`}
              checked={!muted.includes(kind)}
              onCheckedChange={(checked) => setChatSoundMuted(kind, !checked)}
            />
          }
        >
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Volume2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {soundsIn(voices, soundStyle).map((voice) => (
              <PreviewButton
                key={voice.id}
                id={`${kind}-${voice.id}`}
                label={voice.name}
                compact
                playingId={playingId}
                onPlay={() =>
                  audition(`${kind}-${voice.id}`, () => chatSounds.previewVoice(kind, voice))
                }
              />
            ))}
          </div>
        </SettingsRow>
      ))}

      {!masterOn && masterAvailable ? (
        <p className="px-4 py-3 text-body-sm text-muted-foreground">
          Sounds are currently turned off above. Your individual choices are saved and previews
          still play when you tap Play.
        </p>
      ) : null}

      {chatSave.error ? (
        <p role="alert" className="px-4 py-3 text-body-sm text-destructive">
          Could not save sound setting.
        </p>
      ) : null}
    </SettingsGroup>
  );
}
