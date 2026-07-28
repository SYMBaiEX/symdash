"use client";

/**
 * WorkspaceSection — the viewer's workspace picker + the deeper destinations
 * that used to live in the global nav (Analytics, Integrations, Agent Builder,
 * Admin). Admin is gated on viewer.isAdmin.
 *
 * Reads api.users.viewer (for activeWorkspaceId + isAdmin) and
 * api.workspaces.list; switching writes api.users.setActiveWorkspace and then
 * router.refresh()es so server-rendered chrome picks up the new context (the
 * reactive Convex queries flip on their own).
 */

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
  const manageableCompanies = useQuery(
    api.agentBuilder.listManageableCompanies,
  );
  const setActiveWorkspace = useMutation(api.users.setActiveWorkspace);
  const router = useRouter();

  const [switchingId, setSwitchingId] =
    React.useState<Id<"workspaces"> | null>(null);

  const activeId = viewer?.activeWorkspaceId;
  const list = (workspaces ?? []).filter(
    (w): w is NonNullable<typeof w> => w != null,
  );

  const handleSwitch = async (workspaceId: Id<"workspaces">, name: string) => {
    if (switchingId || workspaceId === activeId) return;
    setSwitchingId(workspaceId);
    try {
      await setActiveWorkspace({ workspaceId });
      toast.success("Workspace switched", {
        description: `${name} is now your active workspace.`,
      });
      // Reactive queries flip on their own; refresh re-syncs any server chrome.
      router.refresh();
    } catch {
      toast.error("Couldn't switch workspace");
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <>
      <SettingsCard>
        <SettingsCardHead
          icon={Lucide.Building2}
          title="Workspace"
          description="Your workspaces — pick the active one"
        />
        <SettingsCardBody>
          {workspaces === undefined ? (
            <div className="space-y-2" role="status" aria-busy="true">
              <span className="sr-only">Loading workspaces…</span>
              <Skeleton className="h-4 w-48 rounded" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : list.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No workspace selected.
            </p>
          ) : (
            <ul className="space-y-2">
              {list.map((w) => {
                const isActive = w._id === activeId;
                const isSwitching = switchingId === w._id;
                return (
                  <li key={String(w._id)}>
                    <SettingsRow
                      icon={isActive ? Lucide.Rocket : Lucide.Building2}
                      tone={isActive ? "primary" : "muted"}
                      title={w.name}
                      blurb={
                        <span className="font-mono text-[11px]">
                          {w.role} · {w._id}
                        </span>
                      }
                      trailing={
                        isActive ? (
                          <SettingsPill tone="success">Active</SettingsPill>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleSwitch(w._id, w.name)}
                            disabled={switchingId !== null}
                            aria-busy={isSwitching}
                            className="h-8 rounded-lg"
                          >
                            {isSwitching ? (
                              <Lucide.Loader2
                                className="size-3.5 animate-spin"
                                aria-hidden
                              />
                            ) : (
                              <Lucide.ArrowLeftRight
                                className="size-3.5"
                                aria-hidden
                              />
                            )}
                            Switch
                          </Button>
                        )
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsCardBody>
      </SettingsCard>

      <WorkspaceToolsCard
        isAdmin={viewer?.isAdmin ?? false}
        canManageAgents={(manageableCompanies?.length ?? 0) > 0}
      />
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
  agentManagementOnly?: boolean;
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
    agentManagementOnly: true,
  },
  {
    href: "/admin",
    icon: Lucide.ShieldCheck,
    title: "Admin",
    blurb: "Workspace administration and controls.",
    adminOnly: true,
  },
];

function WorkspaceToolsCard({
  isAdmin,
  canManageAgents,
}: {
  isAdmin: boolean;
  canManageAgents: boolean;
}) {
  const visible = TOOLS.filter(
    (tool) =>
      (!tool.adminOnly || isAdmin) &&
      (!tool.agentManagementOnly || canManageAgents),
  );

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
