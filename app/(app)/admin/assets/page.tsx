"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { Image as ImageIcon } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminShellHeader } from "@/components/admin/AdminShellHeader";
import { AssetManager } from "@/components/admin/AssetManager";

/**
 * Admin Asset Manager (/admin/assets). Gated to admins — non-admins are
 * redirected to the command center. Shares the Starlight Discord shell: a
 * glass-panel AdminNav rail beside a glass-headed, self-scrolling main pane.
 */
export default function AdminAssetsPage() {
  const router = useRouter();
  const viewer = useQuery(api.users.viewer);

  useEffect(() => {
    if (viewer && !viewer.isAdmin) router.replace("/command-center");
  }, [viewer, router]);

  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden gap-0 sm:gap-2.5 sm:p-2.5">
      {/* ── Column: admin nav rail ── */}
      <AdminNav />

      {/* ── Column: main pane ── */}
      <section className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none sm:rounded-2xl">
        <AdminShellHeader
          icon={ImageIcon}
          title="Asset Manager"
          eyebrow="Swappable game assets"
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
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
        </div>
      </section>
    </div>
  );
}
