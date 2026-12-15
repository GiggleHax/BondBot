import type { ComponentProps } from "react";
import { useState } from "react";
import { canPlay, play } from "../lib/motion/quiet-motion";

/** A chat picture that fades in as it settles, once it can be drawn. */
export function ArrivingImage({ alt, ...props }: ComponentProps<"img">) {
  const [waiting, setWaiting] = useState(canPlay);
  return (
    <img
      {...props}
      alt={alt}
      style={waiting ? { opacity: 0 } : undefined}
      onError={() => setWaiting(false)}
      onLoad={(event) => {
        setWaiting(false);
        play(
          event.currentTarget,
          [
            { opacity: 0, transform: "scale(1.04)" },
            { opacity: 1, transform: "none" },
          ],
          380,
        );
      }}
    />
  );
}
