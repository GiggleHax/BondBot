import { useLingui } from "@lingui/react/macro";
import { useTypedText } from "@rakazo/chat-ui/hooks";
import { ChatReasoningMarkdown } from "@rakazo/chat-ui/web";
import { CopyTextFallback, useCopyText } from "@rakazo/ui-web";
import { Check, ChevronRight, Copy } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { webLogoAvatarActivity } from "../../../../lib/bots/logo-avatar-activity";
import { typingEffectPreference } from "../../../../lib/preferences/chat-style-prefs";
import { reasoningPreference } from "../../../../lib/reasoning-preference";

const subscribeToNoRun = () => () => {};

/** The model's reasoning for a turn: small grey text, open by default, tap the heading to fold it (local addition). */
export function ReasoningBlock({
  reasoning,
  live = false,
  latestRun,
}: {
  reasoning: string;
  live?: boolean;
  latestRun?: { threadId: string; runId: string };
}) {
  const thinking = useSyncExternalStore(
    latestRun ? webLogoAvatarActivity.subscribe : subscribeToNoRun,
    () => !!latestRun && webLogoAvatarActivity.isRunThinking(latestRun.threadId, latestRun.runId),
    () => false,
  );
  const { t } = useLingui();
  const show = reasoningPreference.use();
  const typingEffect = typingEffectPreference.use();
  const shown = useTypedText(reasoning, typingEffect && live);
  const [open, setOpen] = useState(true);
  const [copied, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  const box = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  // While it streams, follow the newest line unless the reader scrolled up.
  useEffect(() => {
    if (live && open && box.current && pinnedRef.current) {
      box.current.scrollTop = box.current.scrollHeight;
    }
  }, [shown, live, open]);
  if (!show) return null;
  return (
    <div className="group/reasoning w-full max-w-full" data-chat-part="reasoning">
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-chat-part-toggle
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1 rounded-md py-0.5 text-body-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
          <span>{live ? "Thinking…" : "Reasoning"}</span>
        </button>
        <button
          type="button"
          data-testid="reasoning-copy-button"
          aria-label={copied ? t`Copied` : t`Copy reasoning`}
          onClick={() => void copy(reasoning)}
          className="grid size-7 place-items-center rounded-md text-muted-foreground transition-opacity hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/reasoning:opacity-100"
        >
          {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
        </button>
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </div>
      {open ? (
        <div
          ref={box}
          dir="auto"
          data-chat-part-body
          data-reasoning-shimmer={thinking || undefined}
          onScroll={(event) => {
            const el = event.currentTarget;
            pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          className="mt-0.5 max-h-[50vh] overflow-y-auto border-s-2 border-border ps-3 text-body-sm leading-relaxed text-muted-foreground data-[reasoning-shimmer]:[&_.rk-chat-markdown>:last-child]:text-shimmer"
        >
          <ChatReasoningMarkdown>{shown}</ChatReasoningMarkdown>
        </div>
      ) : null}
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy reasoning`}
      />
    </div>
  );
}
