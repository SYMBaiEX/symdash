"use client";

import * as React from "react";
import {
  ArrowLeft,
  Save,
  Rocket,
  Play,
  Loader2,
  CircleDot,
  Check,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";

/**
 * Top bar for the builder: back, editable name, dirty indicator, and the three
 * primary actions — Save (saveDraft), Publish (publishWorkflow), Test run
 * (testRun → toast). Action state (saving/publishing/testing) is owned by the
 * builder and passed in so the buttons can show spinners + disable.
 */
export interface WorkflowToolbarProps {
  name: string;
  onNameChange: (name: string) => void;
  status: "draft" | "active" | "archived" | "paused";
  dirty: boolean;
  saving: boolean;
  publishing: boolean;
  testing: boolean;
  hasDraft: boolean;
  onBack: () => void;
  onSave: () => void;
  onPublish: () => void;
  onTestRun: () => void;
  readOnly?: boolean;
  className?: string;
}

export function WorkflowToolbar({
  name,
  onNameChange,
  status,
  dirty,
  saving,
  publishing,
  testing,
  hasDraft,
  onBack,
  onSave,
  onPublish,
  onTestRun,
  readOnly = false,
  className,
}: WorkflowToolbarProps) {
  return (
    <header
      className={cn(
        "brushed flex h-14 shrink-0 items-center gap-2 border-b border-border/50 px-3 backdrop-blur-sm sm:px-4",
        className,
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onBack}
        className="size-9 shrink-0"
        aria-label="Back to workflows"
      >
        <ArrowLeft className="size-4" />
      </Button>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          disabled={readOnly}
          aria-label="Workflow name"
          className="h-9 max-w-[280px] border-transparent bg-transparent px-2 text-sm font-semibold focus-visible:border-border focus-visible:bg-card/40"
        />
        <StatusBadge
          status={
            status === "active"
              ? "active"
              : status === "paused"
                ? "paused"
                : status === "archived"
                  ? "idle"
                  : "working"
          }
          label={
            status === "active"
              ? "Published"
              : status === "paused"
                ? "Paused"
                : status === "archived"
                  ? "Archived"
                  : "Draft"
          }
          className="hidden shrink-0 sm:inline-flex"
        />
        {dirty ? (
          <span className="hidden items-center gap-1 text-[11px] text-muted-foreground md:inline-flex">
            <CircleDot className="size-3 text-primary" aria-hidden />
            Unsaved
          </span>
        ) : !readOnly ? (
          <span className="hidden items-center gap-1 text-[11px] text-muted-foreground/70 md:inline-flex">
            <Check className="size-3" aria-hidden />
            Saved
          </span>
        ) : null}
      </div>

      {!readOnly ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onTestRun}
            disabled={testing}
            className="hidden sm:inline-flex"
          >
            {testing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Play className="size-3.5" aria-hidden />
            )}
            Test run
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSave}
            disabled={saving || !dirty}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Save className="size-3.5" aria-hidden />
            )}
            <span className="hidden sm:inline">Save</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onPublish}
            disabled={publishing || !hasDraft}
          >
            {publishing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Rocket className="size-3.5" aria-hidden />
            )}
            <span className="hidden sm:inline">Publish</span>
          </Button>
        </div>
      ) : null}
    </header>
  );
}

export default WorkflowToolbar;
