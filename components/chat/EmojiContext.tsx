"use client";

/**
 * ServerEmojiProvider — exposes a server's custom emoji (name → image URL) to the
 * Markdown renderer via context, so `:name:` in any message resolves to the
 * uploaded image without threading props through the whole chat tree. Absent
 * provider (DMs, etc.) → `:name:` renders as literal text.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type EmojiMap = Map<string, string>;

const EmojiContext = React.createContext<EmojiMap | null>(null);

export function useEmojiMap(): EmojiMap | null {
  return React.useContext(EmojiContext);
}

export function ServerEmojiProvider({
  companyId,
  children,
}: {
  companyId: Id<"companies">;
  children: React.ReactNode;
}) {
  const emoji = useQuery(api.emoji.listEmoji, { companyId }) as
    | { name: string; url: string }[]
    | undefined;
  const map = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const e of emoji ?? []) m.set(e.name, e.url);
    return m;
  }, [emoji]);
  return (
    <EmojiContext.Provider value={map}>{children}</EmojiContext.Provider>
  );
}
