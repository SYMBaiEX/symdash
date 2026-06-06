"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

// ---------------------------------------------------------------------------
// DiscoverDirectory — full-page public server directory.
//
// Lists discoverable servers (api.companies.listPublic) as cards. Join a server
// without an invite (api.companies.joinPublicServer) → route into it; servers
// you already belong to show "Open" instead. Same data the "+ → Discover" tab
// uses, now promoted to a first-class destination. A search box filters by name
// / description client-side.
// ---------------------------------------------------------------------------

export function DiscoverDirectory() {
  const router = useRouter();
  const servers = useQuery(api.companies.listPublic, {});
  const joinPublic = useMutation(api.companies.joinPublicServer);

  const [query, setQuery] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const loading = servers === undefined;

  const filtered = useMemo(() => {
    if (!servers) return [];
    const q = query.trim().toLowerCase();
    if (!q) return servers;
    return servers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q),
    );
  }, [servers, query]);

  async function handleJoin(id: Id<"companies">) {
    setJoiningId(String(id));
    try {
      const res = await joinPublic({ companyId: id });
      toast.success("Joined the server!", { icon: "🎉" });
      router.push(`/company/${res.companyId}`);
    } catch {
      toast.error("Couldn't join that server.");
    } finally {
      setJoiningId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search / filter bar */}
      <div className="shrink-0 border-b border-border/60 px-4 py-3 sm:px-6">
        <label htmlFor="discover-search" className="sr-only">
          Search servers
        </label>
        <div className="relative">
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
            className="glass-inset h-11 rounded-xl border-border/60 pl-9 text-sm focus:border-primary/50 focus:ring-primary/25"
          />
        </div>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">
        {loading ? (
          <DiscoverGrid>
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[150px] rounded-2xl" />
            ))}
          </DiscoverGrid>
        ) : filtered.length === 0 ? (
          <EmptyState hasServers={(servers?.length ?? 0) > 0} query={query} />
        ) : (
          <DiscoverGrid>
            {filtered.map((s) => (
              <ServerCard
                key={s._id}
                server={s}
                busy={joiningId === String(s._id)}
                onJoin={() => void handleJoin(s._id)}
                onOpen={() => router.push(`/company/${s._id}`)}
              />
            ))}
          </DiscoverGrid>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grid wrapper
// ---------------------------------------------------------------------------

function DiscoverGrid({ children }: { children: React.ReactNode }) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
  onJoin,
  onOpen,
}: {
  server: PublicServer;
  busy: boolean;
  onJoin: () => void;
  onOpen: () => void;
}) {
  return (
    <li className="glass-panel specular flex flex-col gap-3 rounded-2xl p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary/12 text-base font-semibold text-primary ring-1 ring-primary/25">
          {server.iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={server.iconUrl}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            server.name.charAt(0).toUpperCase()
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
            {server.name}
          </h2>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
            <Lucide.Users aria-hidden className="size-3" />
            {server.memberCount} member{server.memberCount === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <p className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-muted-foreground">
        {server.description || (
          <span className="italic text-muted-foreground/60">
            No description provided.
          </span>
        )}
      </p>

      {server.isMember ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpen}
          aria-label={`Open ${server.name}`}
          className="h-11 w-full gap-1.5 rounded-xl text-sm"
        >
          <Lucide.ArrowRight aria-hidden className="size-3.5" />
          Open
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={onJoin}
          aria-label={`Join ${server.name}`}
          className="h-11 w-full gap-1.5 rounded-xl text-sm ring-glow"
        >
          {busy ? (
            <Lucide.Loader2
              aria-hidden
              className="size-3.5 motion-safe:animate-spin"
            />
          ) : (
            <Lucide.Plus aria-hidden className="size-3.5" />
          )}
          {busy ? "Joining…" : "Join"}
        </Button>
      )}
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
  const noMatch = hasServers && query.trim().length > 0;
  return (
    <div
      className={cn(
        "mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-16 text-center",
      )}
    >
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
          <p className="text-sm font-medium text-foreground">
            No servers match “{query.trim()}”
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Try a different search term.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm font-medium text-foreground">
            No public servers yet
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Turn on Discoverable in a server&rsquo;s settings to list it here.
          </p>
        </>
      )}
    </div>
  );
}
