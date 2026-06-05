"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import * as Lucide from "lucide-react";

import { api } from "@/convex/_generated/api";
import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminConsole } from "@/components/admin/AdminConsole";
import { AdminTabs } from "@/components/admin/AdminTabs";

/**
 * Platform admin console (/admin). Gated to admins — non-admins are redirected
 * to the command center. The seed admin (solsymbaiex@gmail.com) and invited
 * admins are promoted automatically on login (see convex/users.bootstrap).
 */
export default function AdminPage() {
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
              <Lucide.ShieldCheck className="h-3.5 w-3.5 text-primary" />
            </span>
            <div>
              <h1 className="font-heading text-sm font-semibold leading-none tracking-tight text-foreground">
                Admin Console
              </h1>
              <p className="mt-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">
                Platform control &amp; access
              </p>
            </div>
          </div>
        </header>

        <AdminTabs />

        <ScrollArea className="flex-1 min-h-0">
          {viewer === undefined ? (
            <div className="space-y-4 p-4 sm:p-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-[120px] rounded-2xl" />
                ))}
              </div>
              <Skeleton className="h-40 w-full rounded-2xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          ) : viewer?.isAdmin ? (
            <AdminConsole />
          ) : (
            <div className="p-6 text-sm text-muted-foreground">Redirecting…</div>
          )}
        </ScrollArea>
      </div>
    </div>
  );
}
