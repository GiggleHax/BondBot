import type { AutoCreateMode, Bot, BotContextPreset, ComputerMode } from "@rakazo/contracts";
import { resolveBotContextPolicy } from "@rakazo/contracts";
import { Button, Switch, toast } from "@rakazo/ui-web";
import {
  ChevronDown,
  Globe,
  Lock,
  MessageSquare,
  Pause,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { useSpaceRpc } from "../../../lib/query/space-rpc";
import { errorText } from "../../../lib/query/user-error";
import { SettingsCard } from "./bot-settings-sections";

const PRESETS: Array<{ value: BotContextPreset; label: string }> = [
  { value: "connected", label: "Connected" },
  { value: "isolated", label: "Isolated" },
  { value: "chat_only", label: "Chat-Only" },
];

const AUTO_MODES: Array<{ value: AutoCreateMode; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "ask", label: "Ask first" },
  { value: "off", label: "Off" },
];

/** Option 1 ("Quiet Glass") Bot Status + Context & Isolation settings card. */
export function ContextIsolationSettings({
  bot,
  computerMode,
  disabled,
  onBotUpdated,
  onSwitchOwnComputer,
}: {
  bot: Bot;
  computerMode: ComputerMode;
  disabled: boolean;
  onBotUpdated: (updated: Bot) => void;
  onSwitchOwnComputer?: () => void;
}) {
  const rpc = useSpaceRpc();
  const [busy, setBusy] = useState(false);
  const [overridesOpen, setOverridesOpen] = useState(false);
  const policy = resolveBotContextPolicy(bot);
  const paused = Boolean(bot.pausedAt);
  const chatOnly = policy.contextMode === "chat_only";

  async function togglePaused(nextPaused: boolean) {
    setBusy(true);
    try {
      const updated = await rpc.bots.setPaused({ botId: bot.id, paused: nextPaused });
      onBotUpdated(updated);
    } catch (error) {
      toast.error(errorText(error, nextPaused ? "Could not pause bot" : "Could not resume bot"));
    } finally {
      setBusy(false);
    }
  }

  async function updateContext(patch: {
    contextMode?: BotContextPreset;
    allowOwnMemory?: boolean;
    allowSharedMemory?: boolean;
    autoMemoryMode?: AutoCreateMode;
    allowOwnSkills?: boolean;
    allowSharedSkills?: boolean;
    autoSkillMode?: AutoCreateMode;
    allowInterBotComms?: boolean;
  }) {
    setBusy(true);
    try {
      const updated = await rpc.bots.update({ botId: bot.id, ...patch });
      onBotUpdated(updated);
    } catch (error) {
      toast.error(errorText(error, "Could not save context settings"));
    } finally {
      setBusy(false);
    }
  }

  const modeSummary =
    policy.contextMode === "connected"
      ? "Shares Space memories, skills, and can communicate with other bots."
      : policy.contextMode === "isolated"
        ? "Uses only its own private memories and skills. Hidden from other bots."
        : policy.contextMode === "chat_only"
          ? "Conversation history and instructions only. No memories, skills, or peer access."
          : "Custom context permissions active.";

  const controlsDisabled = disabled || busy;

  return (
    <div className="space-y-3" data-testid="bot-context-isolation-settings">
      <SettingsCard>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-body font-medium text-foreground">
              {paused ? (
                <Pause size={14} className="text-warning" aria-hidden="true" />
              ) : (
                <Play size={14} className="text-success" aria-hidden="true" />
              )}
              <span>Bot status</span>
            </div>
            <p className="mt-0.5 text-body-sm text-muted-foreground">
              {paused ? "Paused — standby, all triggers blocked" : "Active — responds normally"}
            </p>
          </div>
          <Switch
            aria-label="Bot active"
            data-testid="bot-pause-switch"
            checked={!paused}
            disabled={controlsDisabled}
            onCheckedChange={(active) => void togglePaused(!active)}
          />
        </div>
      </SettingsCard>

      <SettingsCard>
        <div className="space-y-3 px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-body font-medium text-foreground">Context &amp; Isolation</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-caption font-medium text-muted-foreground">
              {policy.contextMode === "connected" ? (
                <>
                  <Globe size={11} aria-hidden="true" />
                  Connected
                </>
              ) : policy.contextMode === "isolated" ? (
                <>
                  <Lock size={11} className="text-link" aria-hidden="true" />
                  Isolated
                </>
              ) : policy.contextMode === "chat_only" ? (
                <>
                  <MessageSquare size={11} aria-hidden="true" />
                  Chat-Only
                </>
              ) : (
                <>
                  <SlidersHorizontal size={11} aria-hidden="true" />
                  Custom
                </>
              )}
            </span>
          </div>

          <fieldset
            aria-label="Isolation mode"
            className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1"
          >
            {PRESETS.map((preset) => {
              const selected = policy.contextMode === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={selected}
                  disabled={controlsDisabled}
                  data-testid={`bot-context-preset-${preset.value}`}
                  onClick={() => void updateContext({ contextMode: preset.value })}
                  className={`rounded-md px-2 py-1.5 text-body-sm font-medium transition-colors disabled:opacity-50 ${
                    selected
                      ? preset.value === "isolated"
                        ? "bg-link/15 text-link"
                        : "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </fieldset>

          <p className="text-body-sm text-muted-foreground">{modeSummary}</p>

          {policy.contextMode !== "connected" && computerMode === "team" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-body-sm">
              <div className="min-w-0">
                <div className="font-medium text-warning">Uses shared Team Computer</div>
                <div className="text-caption text-muted-foreground">
                  Files and browser profile are shared with other bots.
                </div>
              </div>
              {onSwitchOwnComputer ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={controlsDisabled || bot.access === "selected"}
                  onClick={onSwitchOwnComputer}
                >
                  Switch to Own Computer
                </Button>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            aria-expanded={overridesOpen}
            data-testid="bot-context-overrides-toggle"
            onClick={() => setOverridesOpen((open) => !open)}
            className="flex w-full items-center justify-between py-1 text-body-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>Customize permissions</span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform ${overridesOpen ? "rotate-180" : ""}`}
            />
          </button>

          {overridesOpen ? (
            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-body-sm font-medium text-foreground">
                    Use Space shared memory
                  </div>
                  <div className="text-caption text-muted-foreground">
                    Built-in Space notes and shared semantic recall
                  </div>
                </div>
                <Switch
                  aria-label="Use Space shared memory"
                  checked={policy.allowSharedMemory}
                  disabled={controlsDisabled || chatOnly}
                  onCheckedChange={(checked) => void updateContext({ allowSharedMemory: checked })}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-body-sm font-medium text-foreground">
                    Use Space shared skills
                  </div>
                  <div className="text-caption text-muted-foreground">
                    Space, organization, and plugin skills
                  </div>
                </div>
                <Switch
                  aria-label="Use Space shared skills"
                  checked={policy.allowSharedSkills}
                  disabled={controlsDisabled || chatOnly}
                  onCheckedChange={(checked) => void updateContext({ allowSharedSkills: checked })}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-body-sm font-medium text-foreground">
                    Inter-bot communication
                  </div>
                  <div className="text-caption text-muted-foreground">
                    Peer messaging, bot directory, and cross-chat history
                  </div>
                </div>
                <Switch
                  aria-label="Inter-bot communication"
                  checked={policy.allowInterBotComms}
                  disabled={controlsDisabled}
                  onCheckedChange={(checked) => void updateContext({ allowInterBotComms: checked })}
                />
              </div>

              <div className="space-y-1.5 border-t border-border pt-2.5">
                <div className="text-body-sm font-medium text-foreground">Auto-create memories</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-0.5">
                  {AUTO_MODES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={controlsDisabled || !policy.allowOwnMemory}
                      onClick={() => void updateContext({ autoMemoryMode: opt.value })}
                      className={`rounded-md px-2 py-1 text-caption font-medium transition-colors disabled:opacity-45 ${
                        policy.autoMemoryMode === opt.value
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-body-sm font-medium text-foreground">Auto-create skills</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-0.5">
                  {AUTO_MODES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={controlsDisabled || !policy.allowOwnSkills}
                      onClick={() => void updateContext({ autoSkillMode: opt.value })}
                      className={`rounded-md px-2 py-1 text-caption font-medium transition-colors disabled:opacity-45 ${
                        policy.autoSkillMode === opt.value
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </SettingsCard>
    </div>
  );
}
