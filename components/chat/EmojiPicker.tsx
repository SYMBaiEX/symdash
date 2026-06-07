"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  EMOJI_CATEGORIES,
  getFrequentEmojis,
  getRecentEmojis,
  recordEmojiUse,
} from "./emoji";

/**
 * A lightweight emoji picker in a popover: a search box, a "Frequently used" and
 * "Recent" row sourced from localStorage, then the curated category grid. Picks
 * are recorded so the personalized rows improve over time. Wrap any trigger:
 *
 *   <EmojiPicker onPick={(e) => react(e)}><button>＋</button></EmojiPicker>
 */
export function EmojiPicker({
  children,
  onPick,
  align = "start",
  side = "top",
}: {
  children: React.ReactNode;
  onPick: (emoji: string) => void;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  // Personalized rows are snapshotted when the picker opens (localStorage is a
  // client-only external store, so we read it on the open transition — not in an
  // effect, which would trigger a cascading render).
  const [recent, setRecent] = React.useState<string[]>([]);
  const [frequent, setFrequent] = React.useState<string[]>([]);

  const onOpenChange = React.useCallback((next: boolean) => {
    setOpen(next);
    if (next) {
      setRecent(getRecentEmojis().slice(0, 16));
      setFrequent(getFrequentEmojis(16));
      setQuery("");
    }
  }, []);

  const pick = (emoji: string) => {
    recordEmojiUse(emoji);
    onPick(emoji);
    setOpen(false);
  };

  // Search collapses every category into one filtered grid. Our emoji list has
  // no names, so search matches the raw glyph (handy for pasting one in).
  const q = query.trim();
  const filtered = React.useMemo(() => {
    if (!q) return null;
    const all = EMOJI_CATEGORIES.flatMap((c) => c.emojis);
    return [...new Set(all)].filter((e) => e.includes(q));
  }, [q]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        className="w-[19rem] gap-2 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="glass-inset flex items-center gap-2 rounded-xl px-2.5 py-1.5">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emoji…"
            aria-label="Search emoji"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
          />
        </div>

        <div className="max-h-64 space-y-2.5 overflow-y-auto pr-0.5">
          {filtered ? (
            <Section
              label="Results"
              emojis={filtered}
              onPick={pick}
              empty="No matching emoji"
            />
          ) : (
            <>
              {frequent.length > 0 && (
                <Section label="Frequently used" emojis={frequent} onPick={pick} />
              )}
              {recent.length > 0 && (
                <Section label="Recent" emojis={recent} onPick={pick} />
              )}
              {EMOJI_CATEGORIES.map((c) => (
                <Section
                  key={c.key}
                  label={c.label}
                  emojis={c.emojis}
                  onPick={pick}
                />
              ))}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Section({
  label,
  emojis,
  onPick,
  empty,
}: {
  label: string;
  emojis: string[];
  onPick: (emoji: string) => void;
  empty?: string;
}) {
  return (
    <div>
      <p className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
        {label}
      </p>
      {emojis.length === 0 ? (
        <p className="px-1 py-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="grid grid-cols-8 gap-0.5">
          {emojis.map((emoji, i) => (
            <button
              key={`${emoji}-${i}`}
              type="button"
              onClick={() => onPick(emoji)}
              className={cn(
                "flex aspect-square items-center justify-center rounded-lg text-lg transition-transform",
                "hover:scale-110 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
              aria-label={`React with ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
