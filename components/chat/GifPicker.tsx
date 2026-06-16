"use client";

/**
 * GifPicker — a Tenor GIF search popover. Calls api.gifs.search (which reads
 * TENOR_API_KEY server-side); if GIFs aren't configured it shows a hint. On pick
 * it hands back the GIF URL for the composer to send.
 */

import * as React from "react";
import { useAction } from "convex/react";
import { Search, Loader2, ImageOff } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

type Gif = { id: string; preview: string; url: string };

export function GifPicker({
  onPick,
  children,
}: {
  onPick: (url: string) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const search = useAction(api.gifs.search);
  const [query, setQuery] = React.useState("");
  const [gifs, setGifs] = React.useState<Gif[]>([]);
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [loading, setLoading] = React.useState(false);
  const reqRef = React.useRef(0);

  const run = React.useCallback(
    async (q: string) => {
      const id = ++reqRef.current;
      setLoading(true);
      try {
        const res = await search({ query: q });
        if (id !== reqRef.current) return; // stale
        setConfigured(res.configured);
        setGifs(res.gifs);
      } catch {
        if (id === reqRef.current) setGifs([]);
      } finally {
        if (id === reqRef.current) setLoading(false);
      }
    },
    [search],
  );

  // Load trending on open; debounce subsequent queries.
  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (o && configured === null) void run("");
  };
  React.useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void run(query), 300);
    return () => clearTimeout(t);
  }, [query, open, run]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        className="glass-panel w-80 overflow-hidden rounded-2xl border border-white/[0.08] p-0"
      >
        <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Tenor…"
            autoFocus
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          />
          {loading && (
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-1.5">
          {configured === false ? (
            <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
              <ImageOff className="size-5 text-muted-foreground/50" aria-hidden />
              <p className="text-xs text-muted-foreground">
                GIFs aren&apos;t set up on this server.
              </p>
            </div>
          ) : gifs.length === 0 && !loading ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              No GIFs found.
            </p>
          ) : (
            <div className="columns-2 gap-1.5">
              {gifs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    onPick(g.url);
                    setOpen(false);
                  }}
                  className="mb-1.5 block w-full overflow-hidden rounded-lg ring-1 ring-transparent transition-all hover:ring-primary/50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={g.preview} alt="" loading="lazy" className="w-full" />
                </button>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default GifPicker;
