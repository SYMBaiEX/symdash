"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { Image as ImageIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { AssetManager } from "@/components/admin/AssetManager";

/**
 * Admin Asset Manager (/admin/assets). Gated to admins — non-admins are
 * redirected to the command center. Mirrors the /admin shell: CompanySidebar +
 * brushed header + AdminTabs + scrollable AssetManager (DESIGN_BIBLE §10).
 */
export default function AdminAssetsPage() {
  const router = useRouter();
  const viewer = useQuery(api.users.viewer);

  useEffect(() => {
    if (viewer && !viewer.isAdmin) router.replace("/command-center");
  }, [viewer, router]);

  return (
    <div className="flex flex-1 min-h-0 w-full overflow-hidden">
      {/* Command-center context sidebar */}
      <CompanySidebar />

      <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Page header */}
        <header className="brushed flex h-14 shrink-0 items-center gap-3 border-b border-border/50 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 ring-1 ring-primary/10">
              <ImageIcon className="h-3.5 w-3.5 text-primary" aria-hidden />
            </span>
            <div>
              <h1 className="font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
                Asset Manager
              </h1>
              <p className="mt-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                Swappable game assets
              </p>
            </div>
          </div>
        </header>

        <AdminTabs />

        <ScrollArea className="flex-1 min-h-0">
          {viewer === undefined ? (
            <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[120px] rounded-2xl" />
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-9 w-24 rounded-full" />
                ))}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-52 rounded-2xl" />
                ))}
              </div>
            </div>
          ) : viewer?.isAdmin ? (
            <AssetManager />
          ) : (
            <div className="p-6 text-sm text-muted-foreground">Redirecting…</div>
          )}
        </ScrollArea>
      </div>
    </div>
  );
}
