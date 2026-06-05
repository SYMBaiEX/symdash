"use client";

import { useParams } from "next/navigation";

import type { Id } from "@/convex/_generated/dataModel";
import { useUIStore } from "@/lib/store";
import { CreateTaskDialog } from "@/components/tasks/CreateTaskDialog";

/**
 * Global create-task dialog host. Opened via the UI store (`createTaskOpen`) from
 * the company Topbar "New task" button, an agent panel, or the command palette —
 * instead of the command palette being the task-creation surface. Resolves the
 * active company from the route; an optional preset agent becomes the default
 * assignee. Renders nothing outside a company route (no company to target).
 */
export function GlobalCreateTaskDialog() {
  const params = useParams();
  const companyId =
    (params?.companyId as Id<"companies"> | undefined) ?? undefined;
  const createTaskOpen = useUIStore((s) => s.createTaskOpen);
  const presetTaskAgentId = useUIStore((s) => s.presetTaskAgentId);
  const closeCreateTask = useUIStore((s) => s.closeCreateTask);

  if (!companyId) return null;

  return (
    <CreateTaskDialog
      companyId={companyId}
      open={createTaskOpen}
      onOpenChange={(v) => {
        if (!v) closeCreateTask();
      }}
      defaultAgentId={
        presetTaskAgentId ? (presetTaskAgentId as Id<"agents">) : undefined
      }
    />
  );
}
