"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminShellHeader } from "@/components/admin/AdminShellHeader";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { ContentManager } from "@/components/admin/ContentManager";

/**
 * Admin content manager (/admin/content). Gated to admins — non-admins are
 * redirected to the command center. Renders only its content pane — global
 * tools live in HomeSidebar (col-2) and the admin sub-sections are an
 * in-content AdminTabs strip beneath the slim header.
 */
export default function AdminContentPage() {
  const router = useRouter();
  const viewer = useQuery(api.users.viewer);

  useEffect(() => {
    if (viewer && !viewer.isAdmin) router.replace("/command-center");
  }, [viewer, router]);

  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <AdminShellHeader
        icon={Lucide.FileText}
        title="Content Manager"
        eyebrow="Generated artifacts"
      />
      <AdminTabs />

      <div className="min-h-0 flex-1 overflow-y-auto">
          {viewer === undefined ? (
            <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[120px] rounded-2xl" />
                ))}
              </div>
              <Skeleton className="h-96 w-full rounded-2xl" />
            </div>
          ) : viewer?.isAdmin ? (
            <main aria-label="Content manager">
              <ContentManager />
            </main>
          ) : (
            <div className="p-6 text-sm text-muted-foreground">Redirecting…</div>
          )}
      </div>
    </section>
  );
}
