"use client";

/**
 * MessageSearchDialog — full-text search across a server's channels
 * (api.semantic.searchMessages). Debounced hybrid semantic + lexical search;
 * clicking a
 * result calls onJump(roomId, messageId) so the host can navigate to the channel
 * and scroll/flash the message. Scoped to one channel when `roomId` is passed.
 */

import * as React from "react";
import { useAction } from "convex/react";
import { Search, Hash, Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { agentHue } from "@/components/chat/types";

interface SearchResult {
  id: Id<"roomMessages">;
  roomId: Id<"chatRooms">;
  roomName: string;
  authorName: string;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: number;
}

function relTime(ts: number): string {
  const d = Date.now() - ts;
  const days = Math.floor(d / 86_400_000);
  if (days >= 1) return `${days}d`;
  const hours = Math.floor(d / 3_600_000);
  if (hours >= 1) return `${hours}h`;
  const mins = Math.floor(d / 60_000);
  return mins >= 1 ? `${mins}m` : "now";
}

/** Highlight the matched term inside a snippet. */
function Snippet({ text, term }: { text: string; term: string }) {
  const trimmed = text.length > 220 ? text.slice(0, 220) + "…" : text;
  const tokens = term.trim().split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return <>{trimmed}</>;
  const re = new RegExp(
    `(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  const parts = trimmed.split(re);
  return (
    <>
      {parts.map((p, i) =>
        re.test(p) ? (
          <mark
            key={i}
            className="rounded bg-primary/25 px-0.5 text-foreground"
          >
            {p}
          </mark>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
}

export function MessageSearchDialog({
  companyId,
  roomId,
  open,
  onOpenChange,
  onJump,
}: {
  companyId: Id<"companies">;
  roomId?: Id<"chatRooms"> | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onJump: (roomId: Id<"chatRooms">, messageId: Id<"roomMessages">) => void;
}) {
  const [raw, setRaw] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [searchState, setSearchState] = React.useState<{
    term: string;
    results: SearchResult[];
  }>({ term: "", results: [] });
  const runSearch = useAction(api.semantic.searchMessages);

  // Debounce the query so we don't fire a search on every keystroke.
  React.useEffect(() => {
    const id = setTimeout(() => setTerm(raw.trim()), 220);
    return () => clearTimeout(id);
  }, [raw]);

  // Reset on close (in the handler, not an effect).
  const handleOpenChange = React.useCallback(
    (o: boolean) => {
      if (!o) {
        setRaw("");
        setTerm("");
      }
      onOpenChange(o);
    },
    [onOpenChange],
  );

  React.useEffect(() => {
    if (term.length < 2) return;
    let active = true;
    void runSearch({
      companyId,
      query: term,
      roomId: roomId ?? undefined,
      limit: 30,
    })
      .then((next) => {
        if (active) {
          setSearchState({ term, results: next as SearchResult[] });
        }
      })
      .catch(() => {
        if (active) setSearchState({ term, results: [] });
      });
    return () => {
      active = false;
    };
  }, [companyId, roomId, runSearch, term]);

  const results =
    term.length >= 2 && searchState.term === term
      ? searchState.results
      : undefined;
  const searching = term.length >= 2 && results === undefined;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="glass-panel max-w-xl gap-0 overflow-hidden rounded-2xl border border-white/[0.08] p-0">
        <DialogHeader className="border-b border-border/50 px-4 py-3">
          <DialogTitle className="sr-only">Search messages</DialogTitle>
          <div className="flex items-center gap-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder={
                roomId ? "Search this channel…" : "Search messages…"
              }
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
            {searching && (
              <Loader2
                className="size-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden
              />
            )}
          </div>
        </DialogHeader>

        <div className="max-h-[60vh] min-h-[8rem] overflow-y-auto p-1.5">
          {term.length < 2 ? (
            <p className="px-3 py-10 text-center text-xs text-muted-foreground">
              Type at least 2 characters to search.
            </p>
          ) : results && results.length === 0 ? (
            <p className="px-3 py-10 text-center text-xs text-muted-foreground">
              No messages match “{term}”.
            </p>
          ) : (
            (results ?? []).map((r) => {
              const hue = agentHue(r.authorName);
              return (
                <button
                  key={String(r.id)}
                  type="button"
                  onClick={() => {
                    onJump(r.roomId, r.id);
                    onOpenChange(false);
                  }}
                  className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/30 focus-visible:bg-muted/30 focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    style={{
                      background: `color-mix(in oklch, ${hue} 22%, transparent)`,
                      color: hue,
                    }}
                  >
                    {r.authorName.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground/90">
                        {r.authorName}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Hash className="size-2.5" aria-hidden />
                        {r.roomName}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{relTime(r.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block text-sm leading-snug text-foreground/85">
                      <Snippet text={r.content} term={term} />
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default MessageSearchDialog;
