"use client";

import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import { useUIStore } from "@/lib/store";
import { CreateCompanyWizard } from "@/components/company/CreateCompanyWizard";

/**
 * Global create-company wizard host. Opened from any "+" entry point (CompanyRail,
 * MobileNavDrawer, command palette) via the UI store flag `createCompanyOpen`.
 * Renders the controlled <CreateCompanyWizard> once the viewer's active workspace
 * is known, and routes to the new company on creation.
 */
export function CreateCompanyDialog() {
  const router = useRouter();
  const createCompanyOpen = useUIStore((s) => s.createCompanyOpen);
  const setCreateCompanyOpen = useUIStore((s) => s.setCreateCompanyOpen);
  const viewer = useQuery(api.users.viewer);
  const workspaceId = viewer?.activeWorkspaceId ?? null;

  // Still loading — viewer undefined means the query is in flight; suppress silently.
  if (viewer === undefined) return null;
  // No workspace provisioned yet — BootstrapGate handles setup.
  if (!workspaceId) return null;

  return (
    <CreateCompanyWizard
      workspaceId={workspaceId}
      open={createCompanyOpen}
      onOpenChange={setCreateCompanyOpen}
      onCreated={(id) => {
        setCreateCompanyOpen(false);
        router.push(`/company/${id}`);
      }}
    />
  );
}
