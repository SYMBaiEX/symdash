"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SERVER_CATEGORIES } from "@/lib/serverCategories";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { HOVER_LIFT, STAGGER, listItem } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

// ---------------------------------------------------------------------------
// DiscoverDirectory — full-page public server directory.
//
// Lists discoverable servers (api.companies.listPublic) as premium Starlight
// cards. Join a server without an invite (api.companies.joinPublicServer) →
// route into it; servers you already belong to show "Open" instead. Same data
// the "+ → Discover" tab uses, now promoted to a first-class destination.
//
// Each card leads with a per-server color banner (a stable cool-biased hue
// derived from the company id — the same visual language as the command-center
// ServerCard) so a dense grid still reads with variety. A search box filters by
// name / description client-side; loading, empty (no-public vs no-match), and
// join-pending states are all first-class.
//
// READ discipline: listPublic is deny-safe (returns [] when signed-out / stale),
// so `servers` is `undefined` while loading and `[]` (never throws) otherwise.
// ---------------------------------------------------------------------------

export function DiscoverDirectory() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const servers = useQuery(api.companies.listPublic, {});
  const joinPublic = useMutation(api.companies.joinPublicServer);

  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const loading = servers === undefined;
  const total = servers?.length ?? 0;

  // Categories present among the public servers (drives the filter pills).
  const presentCategories = useMemo(() => {
    const set = new Set<string>();
    for (const s of servers ?? []) {
      if ((s as { category?: string | null }).category) {
        set.add((s as { category?: string }).category as string);
      }
    }
    return SERVER_CATEGORIES.filter((c) => c.value && set.has(c.value));
  }, [servers]);

  const filtered = useMemo(() => {
    if (!servers) return [];
    const q = query.trim().toLowerCase();
    return servers.filter((s) => {
      if (
        categoryFilter &&
        (s as { category?: string | null }).category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [servers, query, categoryFilter]);

  async function handleJoin(id: Id<"companies">) {
    setJoiningId(String(id));
    try {
      const res = await joinPublic({ companyId: id });
      toast.success("You're in — welcome aboard!", { icon: "🚀" });
      router.push(`/company/${res.companyId}`);
    } catch {
      toast.error("Couldn't join that server. Try again.");
    } finally {
      setJoiningId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search / filter bar + live result count */}
      <div className="shrink-0 border-b border-border/60 px-4 py-3 sm:px-6">
        <label htmlFor="discover-search" className="sr-only">
          Search public servers
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
          <div className="relative min-w-0 flex-1">
            <Lucide.Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/60"
            />
            <Input
              id="discover-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search public servers…"
              disabled={loading}
              autoComplete="off"
              spellCheck={false}
              className="h-11 rounded-xl pl-9 pr-9 text-sm"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="tactile absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-white/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Lucide.X aria-hidden className="size-3.5" />
              </button>
            )}
          </div>
          <p
            aria-live="polite"
            className="shrink-0 px-1 text-[11px] font-medium tabular-nums text-muted-foreground/80 sm:px-0 sm:text-right"
          >
            {loading ? (
              <span className="inline-flex items-center gap-1.5">
                <Lucide.Loader2
                  aria-hidden
                  className="size-3 motion-safe:animate-spin"
                />
                Scanning…
              </span>
            ) : query.trim().length > 0 ? (
              <>
                {filtered.length} of {total}{" "}
                {total === 1 ? "server" : "servers"}
              </>
            ) : (
              <>
                {total} public {total === 1 ? "server" : "servers"}
              </>
            )}
          </p>
        </div>

        {/* Category filter pills (only categories that exist) */}
        {presentCategories.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter("")}
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
                categoryFilter === ""
                  ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                  : "bg-muted/30 text-muted-foreground hover:bg-muted/50",
              )}
            >
              All
            </button>
            {presentCategories.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setCategoryFilter(c.value)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-medium transition-colors",
                  categoryFilter === c.value
                    ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                    : "bg-muted/30 text-muted-foreground hover:bg-muted/50",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Content */}
      <div
        aria-busy={loading}
        className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6"
      >
        {loading ? (
          <DiscoverGrid>
            {Array.from({ length: 6 }).map((_, i) => (
              <ServerCardSkeleton key={i} />
            ))}
          </DiscoverGrid>
        ) : filtered.length === 0 ? (
          <EmptyState hasServers={total > 0} query={query} />
        ) : (
          <motion.ul
            variants={
              reduceMotion
                ? undefined
                : { animate: { transition: { staggerChildren: STAGGER.fast } } }
            }
            initial={reduceMotion ? undefined : "initial"}
            animate={reduceMotion ? undefined : "animate"}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {filtered.map((s) => (
              <ServerCard
                key={s._id}
                server={s}
                busy={joiningId === String(s._id)}
                anyJoining={joiningId !== null}
                reduceMotion={!!reduceMotion}
                onJoin={() => void handleJoin(s._id)}
                onOpen={() => router.push(`/company/${s._id}`)}
              />
            ))}
          </motion.ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grid wrapper — shared between the skeleton + empty layouts (the live grid is
// a <motion.ul> inline so it can stagger its children).
// ---------------------------------------------------------------------------

function DiscoverGrid({ children }: { children: React.ReactNode }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {children}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Server card
// ---------------------------------------------------------------------------

type PublicServer = {
  _id: Id<"companies">;
  name: string;
  description: string | null;
  iconUrl: string | null;
  memberCount: number;
  isMember: boolean;
};

function ServerCard({
  server,
  busy,
  anyJoining,
  reduceMotion,
  onJoin,
  onOpen,
}: {
  server: PublicServer;
  busy: boolean;
  anyJoining: boolean;
  reduceMotion: boolean;
  onJoin: () => void;
  onOpen: () => void;
}) {
  // Stable, cool-biased per-server hue — the same banner language as the
  // command-center ServerCard, giving a dense grid visual variety.
  const hue = agentHue(String(server._id));

  return (
    <motion.li
      variants={reduceMotion ? undefined : listItem}
      whileHover={reduceMotion ? undefined : HOVER_LIFT}
      className="h-full"
    >
      <div
        className={cn(
          "group glass-panel specular relative flex h-full flex-col overflow-hidden rounded-2xl border border-border/60 p-0",
          "transition-[border-color,box-shadow] duration-200",
          "hover:border-primary/40",
        )}
      >
        {/* Banner — a per-server colored header strip (Discord guild language). */}
        <span
          aria-hidden
          className="block h-12 w-full shrink-0"
          style={{
            background: `linear-gradient(135deg, color-mix(in oklch, ${hue} 32%, transparent), color-mix(in oklch, ${hue} 8%, transparent))`,
          }}
        />

        {/* Identity — icon overlaps the banner like a guild glyph. */}
        <div className="-mt-6 flex items-start gap-3 px-4">
          <span
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-background ring-4 ring-background"
          >
            <span
              className="flex size-full items-center justify-center overflow-hidden rounded-2xl text-base font-semibold"
              style={{
                background: `color-mix(in oklch, ${hue} 18%, transparent)`,
                border: `1px solid color-mix(in oklch, ${hue} 40%, transparent)`,
                boxShadow: `0 0 18px -4px color-mix(in oklch, ${hue} 45%, transparent)`,
                color: hue,
              }}
            >
              {server.iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={server.iconUrl}
                  alt=""
                  className="size-full object-cover"
                  loading="lazy"
                />
              ) : (
                server.name.charAt(0).toUpperCase()
              )}
            </span>
          </span>

          <div className="mt-6 flex min-w-0 flex-1 items-center justify-end">
            {server.isMember ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/12 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-primary">
                <Lucide.Check aria-hidden className="size-3" />
                Joined
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <Lucide.Globe aria-hidden className="size-3" />
                Public
              </span>
            )}
          </div>
        </div>

        {/* Name + member count */}
        <div className="mt-2.5 min-w-0 px-4">
          <h2 className="truncate font-heading text-base font-semibold leading-tight tracking-tight text-foreground">
            {server.name}
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lucide.Users
              aria-hidden
              className="size-3.5 text-muted-foreground/70"
            />
            <span className="tabular-nums text-foreground/85">
              {server.memberCount.toLocaleString()}
            </span>
            {server.memberCount === 1 ? "member" : "members"}
          </p>
        </div>

        {/* Description */}
        <p className="mt-2 line-clamp-2 min-h-[2.5rem] px-4 text-xs leading-relaxed text-muted-foreground">
          {server.description || (
            <span className="italic text-muted-foreground/55">
              No description provided.
            </span>
          )}
        </p>

        {/* Action — Open (member) or Join (with pending state). */}
        <div className="mt-auto px-4 pb-4 pt-4">
          {server.isMember ? (
            <Button
              type="button"
              variant="outline"
              onClick={onOpen}
              aria-label={`Open ${server.name}`}
              className="h-11 w-full gap-1.5 rounded-xl text-sm"
            >
              Open
              <Lucide.ArrowRight
                aria-hidden
                className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy || anyJoining}
              aria-busy={busy}
              onClick={onJoin}
              aria-label={`Join ${server.name}`}
              className="h-11 w-full gap-1.5 rounded-xl text-sm ring-glow"
            >
              {busy ? (
                <>
                  <Lucide.Loader2
                    aria-hidden
                    className="size-4 motion-safe:animate-spin"
                  />
                  Joining…
                </>
              ) : (
                <>
                  <Lucide.Plus aria-hidden className="size-4" />
                  Join server
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </motion.li>
  );
}

// ---------------------------------------------------------------------------
// Skeleton — mirrors the live card silhouette (banner, icon, lines, action).
// ---------------------------------------------------------------------------

function ServerCardSkeleton() {
  return (
    <li className="glass-panel flex h-full flex-col overflow-hidden rounded-2xl border border-border/60 p-0">
      <Skeleton className="h-12 w-full rounded-none" />
      <div className="-mt-6 px-4">
        <Skeleton className="size-12 rounded-2xl ring-4 ring-background" />
      </div>
      <div className="mt-2.5 space-y-2 px-4">
        <Skeleton className="h-4 w-3/5 rounded-md" />
        <Skeleton className="h-3 w-2/5 rounded-md" />
      </div>
      <div className="mt-3 space-y-1.5 px-4">
        <Skeleton className="h-3 w-full rounded-md" />
        <Skeleton className="h-3 w-4/5 rounded-md" />
      </div>
      <div className="mt-auto px-4 pb-4 pt-4">
        <Skeleton className="h-11 w-full rounded-xl" />
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Empty state — distinguishes "nothing public yet" from "no search matches".
// ---------------------------------------------------------------------------

function EmptyState({
  hasServers,
  query,
}: {
  hasServers: boolean;
  query: string;
}) {
  const trimmed = query.trim();
  const noMatch = hasServers && trimmed.length > 0;
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-16 text-center">
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20"
        style={{ boxShadow: "0 0 20px -8px var(--glow)" }}
      >
        {noMatch ? (
          <Lucide.SearchX className="size-6" />
        ) : (
          <Lucide.Compass className="size-6" />
        )}
      </span>
      {noMatch ? (
        <>
          <p className="font-heading text-sm font-semibold text-foreground">
            No servers match “{trimmed}”
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Try a different search term to find your crew.
          </p>
        </>
      ) : (
        <>
          <p className="font-heading text-sm font-semibold text-foreground">
            No public servers yet
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Turn on Discoverable in a server&rsquo;s settings to list it here for
            everyone to find.
          </p>
        </>
      )}
    </div>
  );
}
