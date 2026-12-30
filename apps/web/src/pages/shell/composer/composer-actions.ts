import type {
  CardAnswer,
  LoginFieldInput,
  MessageReaction,
  ThreadMessage,
} from "@rakazo/contracts";
import type { ComposerMention, FoldedTranscript } from "@rakazo/core";
import type { RefObject } from "react";
import type { PendingSend } from "../../../lib/composer/pending-send";
import type { RpcClient } from "../../../lib/query/rpc";
import type { PendingAttachment } from "../chat/chat-shared";
import type { usePointAsk } from "../point-ask/use-point-ask";
import type { ArmedQuote } from "./use-composer-reply";

export interface ComposerActionsResult {
  pointAsk: (NonNullable<ReturnType<typeof usePointAsk>> & { sending: boolean }) | null;
  activePendingAttachments: PendingAttachment[];
  attachmentNotice: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onAttachmentPick: (files: FileList | readonly File[] | null) => boolean;
  removeAttachment: (attachment: PendingAttachment) => void;
  discardThreadAttachments: (threadKey: string) => void;
  replyTarget: ThreadMessage | null;
  replyQuotes: readonly ArmedQuote[];
  replyToMessage: (message: ThreadMessage) => void;
  addQuote: (message: ThreadMessage, text: string) => void;
  removeQuote: (index: number) => void;
  setQuoteComment: (index: number, comment: string) => void;
  clearReply: () => void;
  sending: boolean;
  stopping: boolean;
  sentRunIds: RefObject<Set<string>>;
  pendingSendBotId: string | undefined;
  pendingSends: PendingSend[];
  sentCount: number;
  sideThreadId: string | undefined;
  transcriptProps: {
    onAnswer: (
      message: ThreadMessage,
      text: CardAnswer["answer"],
      fields?: LoginFieldInput[],
      dismiss?: boolean,
      remember?: false,
    ) => Promise<void>;
    onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
    meId: string | undefined;
    rpc: RpcClient;
    followRequest: number;
    transcript?: FoldedTranscript<ThreadMessage>;
  };
  sendMessage: (
    draft: string,
    mentions: ComposerMention[],
    clientNonce: string,
    imageHandling?: "file",
  ) => Promise<boolean>;
  stopRun: () => Promise<void>;
  answerMessage: (
    message: ThreadMessage,
    text: CardAnswer["answer"],
    fields?: LoginFieldInput[],
    dismiss?: boolean,
    remember?: false,
  ) => Promise<void>;
  reactToMessage: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  sendError: string | null;
  setSendError: (message: string | null) => void;
  imageConfirmation: boolean;
  clearImageConfirmation: () => void;
  dismissedRunErrorIds: ReadonlySet<string>;
  displayedRunError: string | null;
  displayedRunErrorId: string | null;
  handleRunErrorPresented: (runId: string) => void;
  dismissComposerError: () => void;
  retryRun: (() => void) | undefined;
  startFocusPrompt: (botId: string) => Promise<void>;
  sendFilesToTarget: (
    target: DirectFileTarget,
    files: FileList | readonly File[] | null,
    options?: { onAccepted?: () => void; recordingSkillBotId?: string },
  ) => Promise<boolean>;
}

/** A chat target that can receive directly dropped files. */
export type DirectFileTarget = {
  kind: "bot" | "group";
  id: string;
  spaceId: string;
  name?: string;
  notifyOnFinish?: boolean;
};
