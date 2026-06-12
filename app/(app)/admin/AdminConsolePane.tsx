"use client";

import * as Lucide from "lucide-react";

import { AdminShellHeader } from "@/components/admin/AdminShellHeader";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { AdminConsole } from "@/components/admin/AdminConsole";

/**
 * Admin console body. Renders the shell chrome (header + tabs) and the
 * AdminConsole. Access is fenced server-side in app/(app)/admin/page.tsx —
 * non-admins are redirected before this ever mounts, so no admin queries fire
 * for them. This component assumes the viewer is a verified admin.
 */
export function AdminConsolePane() {
  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <AdminShellHeader
        icon={Lucide.ShieldCheck}
        title="Admin Console"
        eyebrow="Platform control & access"
      />
      <AdminTabs />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <AdminConsole />
      </div>
    </section>
  );
}
