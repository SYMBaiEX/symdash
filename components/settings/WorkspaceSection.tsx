"use client";

/**
 * WorkspaceSection — the viewer's active workspace context + the deeper
 * destinations that used to live in the global nav (Analytics, Integrations,
 * Agent Builder, Admin). Admin is gated on viewer.isAdmin.
 *
 * Reads api.users.viewer (for activeWorkspaceId + isAdmin) and
 * api.workspaces.list. Both reads are resilient; no mutations here.
 */

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsRow,
  SettingsPill,
} from "./primitives";

export function WorkspaceSection() {
  const viewer = useQuery(api.users.viewer);
  const workspaces = useQuery(api.workspaces.list);

  const activeId = viewer?.activeWorkspaceId;
  const active = workspaces?.find((w) => w != null && w._id === activeId) ?? null;

  return (
    <>
      <SettingsCard>
        <SettingsCardHead
          icon={Lucide.Building2}
          title="Workspace"
          description="Your active workspace context"
        />
        <SettingsCardBody>
          {workspaces === undefined ? (
            <div className="space-y-2" role="status" aria-busy="true">
              <span className="sr-only">Loading workspace…</span>
              <Skeleton className="h-4 w-48 rounded" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : !active ? (
            <p className="text-sm text-muted-foreground">
              No workspace selected.
            </p>
          ) : (
            <SettingsRow
              icon={Lucide.Rocket}
              tone="primary"
              title={active.name}
              blurb={
                <span className="font-mono text-[11px]">{active._id}</span>
              }
              trailing={<SettingsPill tone="success">Active</SettingsPill>}
            />
          )}

          {workspaces && workspaces.length > 1 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              You have {workspaces.length} workspaces. Multi-workspace switching
              coming soon.
            </p>
          ) : null}
        </SettingsCardBody>
      </SettingsCard>

      <WorkspaceToolsCard isAdmin={viewer?.isAdmin ?? false} />
    </>
  );
}

// ---------------------------------------------------------------------------
// WorkspaceToolsCard — links to the deeper destinations. Admin row is gated.
// ---------------------------------------------------------------------------

interface WorkspaceTool {
  href: string;
  icon: LucideIcon;
  title: string;
  blurb: string;
  adminOnly?: boolean;
}

const TOOLS: WorkspaceTool[] = [
  {
    href: "/analytics",
    icon: Lucide.BarChart3,
    title: "Analytics",
    blurb: "Revenue, cost & throughput across your workspace.",
  },
  {
    href: "/integrations",
    icon: Lucide.Workflow,
    title: "Integrations",
    blurb: "Connect external tools and data sources.",
  },
  {
    href: "/agents/builder",
    icon: Lucide.Bot,
    title: "Agent Builder",
    blurb: "Design and configure your AI agents.",
  },
  {
    href: "/admin",
    icon: Lucide.ShieldCheck,
    title: "Admin",
    blurb: "Workspace administration and controls.",
    adminOnly: true,
  },
];

function WorkspaceToolsCard({ isAdmin }: { isAdmin: boolean }) {
  const visible = TOOLS.filter((t) => !t.adminOnly || isAdmin);

  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.LayoutGrid}
        title="Workspace tools"
        description="Analytics, integrations & more"
      />
      <SettingsCardBody>
        <ul className="grid gap-2 sm:grid-cols-2">
          {visible.map((tool) => {
            const Icon = tool.icon;
            return (
              <li key={tool.href}>
                <Link
                  href={tool.href}
                  className={cn(
                    "glass-inset group flex min-h-[44px] items-center gap-3 rounded-xl px-4 py-3 transition-colors",
                    "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/25 transition-colors group-hover:bg-primary/20"
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {tool.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {tool.blurb}
                    </p>
                  </div>
                  <Lucide.ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-muted-foreground"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </SettingsCardBody>
    </SettingsCard>
  );
}

export default WorkspaceSection;
