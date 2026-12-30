import { useState } from "react";
import { authClient } from "../../../../lib/auth/auth";

/**
 * My photo beside the "You" header, or my initial when I have not set one. The session is read
 * here, not in the row: the row would redraw every message each time the session refreshes.
 */
function OwnAvatar() {
  const me = authClient.useSession().data?.user;
  const image = me?.image;
  const name = me?.name ?? me?.email;
  const [failed, setFailed] = useState(false);
  if (image && !failed) {
    return (
      <img
        src={image}
        alt=""
        width={22}
        height={22}
        onError={() => setFailed(true)}
        className="size-[22px] shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      // off-scale: the small initial inside a 22px avatar.
      className="grid size-[22px] shrink-0 place-items-center rounded-full bg-chat-user text-[11px] font-bold text-chat-user-foreground"
    >
      {(name?.trim()?.[0] ?? "Y").toUpperCase()}
    </span>
  );
}

/** The header over the first of your own messages in a row. */
export function OwnSenderLabel() {
  return (
    <div
      data-testid="own-sender-label"
      data-sent-label=""
      className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight text-foreground"
      dir="auto"
    >
      <OwnAvatar />
      You
    </div>
  );
}
