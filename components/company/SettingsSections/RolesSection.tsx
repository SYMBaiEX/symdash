"use client";

/**
 * RolesSection — the server's role manager. Thin wrapper around the existing
 * full role manager (RolesPanel), which already lists roles, gates on
 * myRoleSummary.canManage, and handles create / edit / delete / assign. Shared
 * by the Server Settings dialog AND the full in-shell view so the role logic
 * lives in exactly one place.
 */

import type { Id } from "@/convex/_generated/dataModel";
import { RolesPanel } from "@/components/company/RolesPanel";

export function RolesSection({ companyId }: { companyId: Id<"companies"> }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <RolesPanel companyId={companyId} />
    </div>
  );
}

export default RolesSection;
