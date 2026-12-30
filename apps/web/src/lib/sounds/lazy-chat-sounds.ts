import type { ProductEvent } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { ChatSoundCue } from "./chat-sound-events";
import type { ChatSounds, TickKind } from "./chat-sounds";
import type { TickVoice } from "./tick-voices";

/**
 * Lightweight startup facade for chat sound synthesis and playback.
 * Loads the Web Audio engine and sound catalog lazily when sounds are enabled or previewed.
 */
class LazyChatSounds {
  private enabled = false;
  private engine: ChatSounds | null = null;
  private loading: Promise<ChatSounds> | null = null;

  private loadEngine(): Promise<ChatSounds> {
    if (this.engine) return Promise.resolve(this.engine);
    if (!this.loading) {
      this.loading = import("./chat-sounds").then(({ chatSounds }) => {
        this.engine = chatSounds;
        chatSounds.setEnabled(this.enabled);
        return chatSounds;
      });
      this.loading.catch(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.engine) {
      this.engine.setEnabled(enabled);
    } else if (enabled) {
      void bestEffort("load chat sounds", this.loadEngine());
    }
  }

  stopPreview() {
    this.engine?.stopPreview();
  }

  async previewCue(cue: ChatSoundCue): Promise<number> {
    return (await this.loadEngine()).previewCue(cue);
  }

  async previewCueOption(cue: ChatSoundCue, optionId: string): Promise<number> {
    return (await this.loadEngine()).previewCueOption(cue, optionId);
  }

  async previewVoice(kind: TickKind, voice: TickVoice): Promise<number> {
    return (await this.loadEngine()).previewVoice(kind, voice);
  }

  unlock() {
    if (!this.enabled) return;
    if (this.engine) {
      this.engine.unlock();
      return;
    }
    void bestEffort(
      "chat sound unlock",
      this.loadEngine().then((engine) => engine.unlock()),
    );
  }

  threadEvent(
    event: Pick<ProductEvent, "type" | "payload" | "createdAt" | "threadId" | "botId">,
    meId: string | undefined,
  ) {
    if (!this.enabled) return;
    if (this.engine) {
      this.engine.threadEvent(event, meId);
      return;
    }
    void bestEffort(
      "chat sound threadEvent",
      this.loadEngine().then((engine) => engine.threadEvent(event, meId)),
    );
  }

  play(cue: ChatSoundCue, threadId: string, botId?: string) {
    if (!this.enabled) return;
    if (this.engine) {
      this.engine.play(cue, threadId, botId);
      return;
    }
    void bestEffort(
      "chat sound play",
      this.loadEngine().then((engine) => engine.play(cue, threadId, botId)),
    );
  }

  keystroke(input: Pick<InputEvent, "inputType" | "data">) {
    if (!this.enabled) return;
    if (this.engine) {
      this.engine.keystroke(input);
      return;
    }
    void bestEffort(
      "chat sound keystroke",
      this.loadEngine().then((engine) => engine.keystroke(input)),
    );
  }
}

export const chatSounds = new LazyChatSounds();
