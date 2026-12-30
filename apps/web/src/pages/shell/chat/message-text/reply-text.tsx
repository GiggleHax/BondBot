import { useTypedText } from "@rakazo/chat-ui/hooks";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { UserMentionTarget } from "@rakazo/core";
import { BotAvatar, cn } from "@rakazo/ui-web";
import { Users } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { revealReply } from "../../../../components/messages/work-timeline/work-motion";
import { typingEffectPreference } from "../../../../lib/preferences/chat-style-prefs";

/** A message's body, which rises in once when it takes over from the steps above it. */
export function ReplyReveal({
  enabled,
  delay,
  className,
  children,
}: {
  enabled: boolean;
  delay: number;
  className: string;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [first] = useState({ enabled, delay });
  useLayoutEffect(() => {
    if (first.enabled && body.current) revealReply(body.current, first.delay);
  }, [first]);
  return (
    <div ref={body} className={className}>
      {children}
    </div>
  );
}

export function UserMention({
  target,
  text,
  onOpenBot,
}: {
  target: UserMentionTarget;
  text: string;
  onOpenBot: (botId: string) => void;
}) {
  // Chromium inserts newlines around block and flex children when copying or quoting a selection.
  const chip =
    "inline-block max-w-full truncate rounded-full bg-current/15 px-1.5 align-middle font-medium select-text";
  const icon =
    "me-1 inline-block align-middle leading-none [&_div]:inline-block [&_img]:inline-block [&_svg]:inline-block";
  const label = <span dir="auto">{text}</span>;
  return target.kind === "bot" ? (
    <button
      type="button"
      className={cn(chip, "hover:bg-current/25")}
      onClick={() => onOpenBot(target.id)}
    >
      <BotAvatar
        className={icon}
        identity={target.id}
        color={target.color}
        avatarSet={target.avatarSet}
        size={15}
      />
      {label}
    </button>
  ) : (
    <span className={chip}>
      <Users aria-hidden="true" className={cn(icon, "size-4")} />
      {label}
    </span>
  );
}

/**
 * Reply text, typed out in a quick burst while it streams in, or once when a finished reply
 * arrives while the chat is open. Whether to type in is fixed when it first shows, so a reply
 * that has typed out never types again, and one that was still typing when it finished goes on.
 */
export function TypedMarkdown({
  text,
  streaming = false,
  typeIn = false,
  renderMention,
  onOpenPage,
}: {
  text: string;
  streaming?: boolean;
  typeIn?: boolean;
} & Pick<ComponentProps<typeof ChatMarkdown>, "renderMention" | "onOpenPage">) {
  const typingEffect = typingEffectPreference.use();
  const [typesIn] = useState(typeIn || streaming);
  const shown = useTypedText(text, typingEffect && (streaming || typesIn));
  return (
    <ChatMarkdown
      streaming={streaming || shown.length < text.length}
      renderMention={renderMention}
      onOpenPage={onOpenPage}
    >
      {shown}
    </ChatMarkdown>
  );
}
