"use client";

import * as React from "react";
import { useTypingNames, type TypingSurface } from "@/hooks/useTyping";

/** Renders "X is typing…" / "X, Y are typing…" with an animated ellipsis. */
export function TypingIndicator({
  surface,
  surfaceId,
  className,
}: {
  surface: TypingSurface;
  surfaceId: string;
  className?: string;
}) {
  const names = useTypingNames(surface, surfaceId);
  if (names.length === 0) return null;

  let label: string;
  if (names.length === 1) label = `${names[0]} is typing`;
  else if (names.length === 2) label = `${names[0]} and ${names[1]} are typing`;
  else if (names.length === 3)
    label = `${names[0]}, ${names[1]} and ${names[2]} are typing`;
  else label = `${names[0]}, ${names[1]} and ${names.length - 2} others are typing`;

  return (
    <div
      className={
        "flex items-center gap-1.5 px-1 text-xs text-muted-foreground " +
        (className ?? "")
      }
      aria-live="polite"
    >
      <span className="motion-reduce:hidden flex items-end gap-0.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1 motion-safe:animate-bounce rounded-full bg-muted-foreground/60"
            style={{ animationDelay: `${i * 0.15}s` }}
          />
        ))}
      </span>
      <span className="truncate">{label}…</span>
    </div>
  );
}

export default TypingIndicator;
