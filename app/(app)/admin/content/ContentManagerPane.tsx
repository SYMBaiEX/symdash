"use client";

import * as Lucide from "lucide-react";

import { AdminShellHeader } from "@/components/admin/AdminShellHeader";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { ContentManager } from "@/components/admin/ContentManager";

/**
 * Admin content-manager body. Renders the shell chrome (header + tabs) and the
 * ContentManager. Access is fenced server-side in
 * app/(app)/admin/content/page.tsx — non-admins are redirected before this ever
 * mounts, so no admin queries fire for them. Assumes a verified admin.
 */
export function ContentManagerPane() {
  return (
    <section className="glass-panel flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden rounded-none md:rounded-2xl">
      <AdminShellHeader
        icon={Lucide.FileText}
        title="Content Manager"
        eyebrow="Generated artifacts"
      />
      <AdminTabs />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <section aria-label="Content manager">
          <ContentManager />
        </section>
      </div>
    </section>
  );
}
