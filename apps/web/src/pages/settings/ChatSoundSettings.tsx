// Local addition (BondBot): compact per-category sound switches with auto-play dropdown pickers.
import { useTimeout } from "@rakazo/chat-ui/hooks";
import {
  Button,
  Input,
  Label,
  OptionSelect,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from "@rakazo/ui-web";
import { Check, ChevronDown, Trash2, Volume2 } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useAccountChatPreferences } from "../../lib/preferences/chat-preferences";
import type { ChatSoundKind } from "../../lib/preferences/chat-sound-mutes-pref";
import {
  mutedChatSoundsPreference,
  setChatSoundMuted,
} from "../../lib/preferences/chat-sound-mutes-pref";
import {
  activeCustomMixIdPreference,
  activeSavedCustomMix,
  activeSoundIds,
  applyCustomSoundMix,
  applySoundStylePreset,
  customSoundMixesPreference,
  deleteCustomSoundMix,
  disabledChatSoundsPreference,
  isSoundMixCustom,
  saveCustomSoundMix,
  selectAllSoundOptions,
  toggleSoundOption,
} from "../../lib/preferences/chat-sound-selections-pref";
import { soundStylePreference } from "../../lib/preferences/sound-style-pref";
import { chatSounds } from "../../lib/sounds/chat-sounds";
import type { BaseSoundStyle, SoundOption } from "../../lib/sounds/sound-catalog";
import { CUE_BY_KIND, soundOptionsFor, VOICE_BY_KIND } from "../../lib/sounds/sound-catalog";
import type { SoundStyle } from "../../lib/sounds/sound-styles";
import { SOUND_STYLES, soundsIn } from "../../lib/sounds/sound-styles";

type CategoryRow = {
  readonly kind: ChatSoundKind;
  readonly label: string;
  readonly description: string;
};

const CATEGORY_ROWS: readonly CategoryRow[] = [
  {
    kind: "sent",
    label: "Message sent",
    description: "Plays when you send a message.",
  },
  {
    kind: "keys",
    label: "You typing",
    description: "Pulsar key click on each key you press in the message box.",
  },
  {
    kind: "thinking",
    label: "Bot thinking",
    description: "Quiet pulse while a bot reasons.",
  },
  {
    kind: "typing",
    label: "Bot typing",
    description: "Soft patter while a bot writes its reply.",
  },
  {
    kind: "tools",
    label: "Tool activity",
    description: "Subtle sound when a bot runs a tool.",
  },
  {
    kind: "attention",
    label: "Needs attention",
    description: "Plays when a bot asks a question or needs approval.",
  },
  {
    kind: "error",
    label: "Error",
    description: "Distinct alert tone when a run fails.",
  },
];

const ORIGIN_BADGE: Record<BaseSoundStyle, { label: string; className: string }> = {
  retro: { label: "Retro", className: "bg-secondary text-secondary-foreground" },
  retroquake: { label: "Quake", className: "bg-primary/15 text-primary" },
  earlier: { label: "Earlier", className: "bg-muted text-muted-foreground" },
};

function previewOption(kind: ChatSoundKind, optionId: string): Promise<number> {
  if (kind === "keys" || kind === "thinking" || kind === "typing") {
    const voice = soundsIn(VOICE_BY_KIND[kind], "all").find((entry) => entry.id === optionId);
    if (voice) return chatSounds.previewVoice(kind, voice);
  }
  const cue = CUE_BY_KIND[kind as keyof typeof CUE_BY_KIND];
  return chatSounds.previewCueOption(cue, optionId);
}

function categorySummary(
  enabled: boolean,
  activeIds: readonly string[],
  options: readonly SoundOption[],
): string {
  if (!enabled || activeIds.length === 0) return "Off";
  if (activeIds.length === options.length) return `All (${options.length})`;
  if (activeIds.length === 1) {
    return options.find((entry) => entry.id === activeIds[0])?.name ?? "1 active";
  }
  return `${activeIds.length} of ${options.length} active`;
}

function handleDropdownKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]'),
  ];
  if (items.length === 0) return;
  const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
  const delta = event.key === "ArrowDown" ? 1 : -1;
  const nextIndex =
    currentIndex === -1
      ? delta > 0
        ? 0
        : items.length - 1
      : (currentIndex + delta + items.length) % items.length;
  event.preventDefault();
  items[nextIndex]?.focus();
}

function SoundCategoryDropdown({
  row,
  enabled,
  activeIds,
  playingId,
  onStartPreview,
  onScheduleHover,
  onCancelHover,
}: {
  row: CategoryRow;
  enabled: boolean;
  activeIds: readonly string[];
  playingId: string | null;
  onStartPreview: (id: string, play: () => Promise<number>) => void;
  onScheduleHover: (id: string, play: () => Promise<number>) => void;
  onCancelHover: () => void;
}) {
  const [open, setOpen] = useState(false);
  const options = soundOptionsFor(row.kind);
  const activeSet = new Set(activeIds);
  const allSelected = enabled && activeIds.length === options.length;
  const summary = categorySummary(enabled, activeIds, options);

  useEffect(() => {
    if (!enabled && open) setOpen(false);
  }, [enabled, open]);

  return (
    <Popover
      open={open && enabled}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) onCancelHover();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!enabled}
            aria-label={`${row.label} sounds`}
            data-testid={`sound-picker-${row.kind}`}
            className="w-44 justify-between gap-2 font-normal"
          >
            <span className="truncate">{summary}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Button>
        }
      />
      <PopoverContent
        align="end"
        className="w-72 gap-1 p-1.5"
        onKeyDown={handleDropdownKeyDown}
        onMouseLeave={onCancelHover}
      >
        <div className="flex items-center justify-between border-b border-border px-2 pt-1 pb-1.5 text-label text-muted-foreground">
          <span>Hover to preview</span>
          {options.length > 1 ? (
            <button
              type="button"
              data-testid={`sound-picker-all-${row.kind}`}
              className="rounded px-1.5 py-0.5 text-primary hover:bg-accent"
              onClick={() => selectAllSoundOptions(row.kind, !allSelected)}
            >
              {allSelected ? "Only 1st" : "Select all"}
            </button>
          ) : null}
        </div>
        <div className="max-h-72 overflow-y-auto py-0.5" role="menu" aria-label={row.label}>
          {options.map((option) => {
            const checked = enabled && activeSet.has(option.id);
            const optionPreviewId = `${row.kind}-${option.id}`;
            const isPlaying = playingId === optionPreviewId;
            const origin = option.styles[0] ?? "retro";
            const badge = ORIGIN_BADGE[origin];
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                data-testid={`sound-option-${row.kind}-${option.id}`}
                onMouseEnter={() =>
                  onScheduleHover(optionPreviewId, () => previewOption(row.kind, option.id))
                }
                onFocus={() =>
                  onScheduleHover(optionPreviewId, () => previewOption(row.kind, option.id))
                }
                onMouseLeave={onCancelHover}
                onClick={() => {
                  const turningOn = toggleSoundOption(row.kind, option.id);
                  if (turningOn) {
                    onStartPreview(optionPreviewId, () => previewOption(row.kind, option.id));
                  }
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-body transition-colors hover:bg-accent focus:bg-accent focus:outline-none"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-background"
                    }`}
                  >
                    {checked ? <Check className="size-3" aria-hidden="true" /> : null}
                  </span>
                  <span className="truncate">{option.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {isPlaying ? (
                    <Volume2 className="size-3.5 text-primary" aria-hidden="true" />
                  ) : null}
                  <span className={`rounded px-1.5 py-0.5 text-label ${badge.className}`}>
                    {badge.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Master sound toggle plus per-category switches and auto-play dropdown sound pickers. */
export function ChatSoundSettings() {
  const { chatPreferences, isLoading, chatSave } = useAccountChatPreferences();
  const muted = mutedChatSoundsPreference.use();
  const soundStyle = soundStylePreference.use();
  const disabledSounds = disabledChatSoundsPreference.use();
  const customMixes = customSoundMixesPreference.use();
  const activeCustomMixId = activeCustomMixIdPreference.use();
  const [namingMix, setNamingMix] = useState(false);
  const [mixName, setMixName] = useState("");
  const masterOn = Boolean(chatPreferences?.notificationSounds);
  const masterAvailable = chatPreferences?.notificationSounds !== undefined;
  const masterId = useId();
  const rowId = useId();
  const [playing, setPlaying] = useState<{
    id: string;
    untilMs: number | null;
    seq: number;
  } | null>(null);
  const [pendingHover, setPendingHover] = useState<{
    id: string;
    play: () => Promise<number>;
    seq: number;
  } | null>(null);
  const previewSeqRef = useRef(0);
  const playingId = playing?.id ?? null;

  useTimeout(() => setPlaying(null), playing?.untilMs ?? null, playing?.seq);
  useTimeout(
    () => {
      if (!pendingHover) return;
      const target = pendingHover;
      setPendingHover(null);
      startPreview(target.id, target.play);
    },
    pendingHover ? 85 : null,
    pendingHover?.seq,
  );

  useEffect(() => () => chatSounds.stopPreview(), []);

  function startPreview(id: string, play: () => Promise<number>) {
    const seq = ++previewSeqRef.current;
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

  function scheduleHover(id: string, play: () => Promise<number>) {
    setPendingHover((current) => ({ id, play, seq: (current?.seq ?? 0) + 1 }));
  }

  function cancelHover() {
    setPendingHover(null);
  }

  const matchedMix = activeSavedCustomMix(
    customMixes,
    activeCustomMixId,
    soundStyle,
    disabledSounds,
    muted,
  );
  const editedSavedMix =
    !matchedMix && activeCustomMixId
      ? (customMixes.find((mix) => mix.id === activeCustomMixId) ?? null)
      : null;
  const isCustom = !matchedMix && (isSoundMixCustom(disabledSounds) || muted.length > 0);
  const pickerValue: string = matchedMix ? matchedMix.id : isCustom ? "custom" : soundStyle;
  const styleOptions: { value: string; label: string; disabled?: boolean }[] = [
    ...SOUND_STYLES.map(({ id, name }) => ({ value: id, label: name })),
    ...customMixes.map((mix) => ({ value: mix.id, label: mix.name })),
    ...(pickerValue === "custom" ? [{ value: "custom", label: "Custom mix", disabled: true }] : []),
  ];

  function openSaveMixPrompt() {
    setMixName(editedSavedMix ? `${editedSavedMix.name} copy` : "");
    setNamingMix(true);
  }

  function handleSaveNewMix() {
    const trimmed = mixName.trim();
    if (!trimmed) return;
    saveCustomSoundMix(trimmed);
    setMixName("");
    setNamingMix(false);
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
          description="Turn all chat and alert sounds on or off for your account. Open any dropdown below and hover to preview."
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
        description="Preset or saved mix. Each new bot receives one distinct sound per action from the enabled choices."
        control={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <OptionSelect
              key={customMixes.map((mix) => mix.id).join(",")}
              size="sm"
              aria-label="Sound style"
              data-testid="sound-style-picker"
              className="w-44"
              value={pickerValue}
              options={styleOptions}
              onValueChange={(id) => {
                if (id === "custom") return;
                if (SOUND_STYLES.some((entry) => entry.id === id)) {
                  applySoundStylePreset(id as SoundStyle);
                } else {
                  applyCustomSoundMix(id);
                }
                setNamingMix(false);
                startPreview("sent", () => chatSounds.previewCue("sent"));
              }}
            />
            {isCustom && !namingMix ? (
              <>
                {editedSavedMix ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="update-custom-mix"
                    onClick={() => saveCustomSoundMix(editedSavedMix.name, editedSavedMix.id)}
                  >
                    Update
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="save-custom-mix-open"
                  onClick={openSaveMixPrompt}
                >
                  Save mix
                </Button>
              </>
            ) : null}
            {matchedMix ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Delete ${matchedMix.name}`}
                data-testid="delete-custom-mix"
                onClick={() => deleteCustomSoundMix(matchedMix.id)}
              >
                <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        }
      />

      {namingMix ? (
        <form
          className="flex flex-wrap items-center justify-end gap-2 border-b border-border/60 px-4 py-2.5"
          data-testid="save-custom-mix-form"
          onSubmit={(event) => {
            event.preventDefault();
            handleSaveNewMix();
          }}
        >
          <Input
            aria-label="Custom mix name"
            data-testid="custom-mix-name-input"
            placeholder="Name your sound mix"
            value={mixName}
            maxLength={40}
            size="sm"
            className="w-48"
            onChange={(event) => setMixName(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            data-testid="save-custom-mix-confirm"
            disabled={!mixName.trim()}
          >
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid="save-custom-mix-cancel"
            onClick={() => setNamingMix(false)}
          >
            Cancel
          </Button>
        </form>
      ) : null}

      {CATEGORY_ROWS.map((row) => {
        const enabled = !muted.includes(row.kind);
        const activeIds = activeSoundIds(row.kind, soundStyle, disabledSounds);
        const hasMultipleOptions = soundOptionsFor(row.kind).length > 1;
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
                {hasMultipleOptions ? (
                  <SoundCategoryDropdown
                    row={row}
                    enabled={enabled}
                    activeIds={activeIds}
                    playingId={playingId}
                    onStartPreview={startPreview}
                    onScheduleHover={scheduleHover}
                    onCancelHover={cancelHover}
                  />
                ) : null}
                <Switch
                  id={`${rowId}-${row.kind}`}
                  data-testid={`chat-sound-${row.kind}`}
                  checked={enabled}
                  onCheckedChange={(checked) => setChatSoundMuted(row.kind, !checked)}
                />
              </div>
            }
          />
        );
      })}

      {!masterOn && masterAvailable ? (
        <p className="px-4 py-3 text-body-sm text-muted-foreground">
          Sounds are currently turned off above. Your choices are saved and dropdown hover previews
          still play.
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
