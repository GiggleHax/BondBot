import type { ComponentProps } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { canPlay, play } from "../lib/motion/quiet-motion";

/** A chat picture that fades in as it settles, once it can be drawn. */
export function ArrivingImage({
  alt,
  style,
  onLoad,
  onError,
  src,
  ...props
}: ComponentProps<"img">) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [waiting, setWaiting] = useState(canPlay);

  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      setWaiting(false);
    }
  }, [src]);

  return (
    <img
      {...props}
      ref={imgRef}
      src={src}
      alt={alt}
      style={waiting ? { ...style, opacity: 0 } : style}
      onError={(event) => {
        setWaiting(false);
        onError?.(event);
      }}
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
        onLoad?.(event);
      }}
    />
  );
}
