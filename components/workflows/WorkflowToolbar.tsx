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
  Undo2,
  Redo2,
  CircleCheck,
  TriangleAlert,
  CircleX,
  MoreVertical,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Top bar for the builder: back, editable name, dirty indicator, an on/off
 * Switch for published workflows (active ⇄ paused — paused workflows refuse
 * to run and their schedule/webhook triggers stop firing), undo/redo, a
 * validation summary, and the three primary actions — Save (saveDraft),
 * Publish (publishWorkflow), Test run (opens the input dialog → testRun).
 * Action state (saving/publishing/testing/togglingStatus) is owned by the
 * builder and passed in so the controls can show spinners + disable.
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
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  errorCount: number;
  warningCount: number;
  onBack: () => void;
  onSave: () => void;
  onPublish: () => void;
  onTestRun: () => void;
  /** Pause toggle (active ⇄ paused); only rendered for published workflows. */
  onToggleStatus?: () => void;
  togglingStatus?: boolean;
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
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  errorCount,
  warningCount,
  onBack,
  onSave,
  onPublish,
  onTestRun,
  onToggleStatus,
  togglingStatus = false,
  readOnly = false,
  className,
}: WorkflowToolbarProps) {
  return (
    <TooltipProvider delayDuration={300}>
    <header
      className={cn(
        "flex h-13 shrink-0 items-center gap-2 border-b border-border/60 px-3 sm:px-4",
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
        {/* On/off toggle — only meaningful once published (active ⇄ paused). */}
        {!readOnly &&
        onToggleStatus &&
        (status === "active" || status === "paused") ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0 items-center">
                <Switch
                  checked={status === "active"}
                  disabled={togglingStatus}
                  onCheckedChange={() => onToggleStatus()}
                  aria-label={
                    status === "active" ? "Pause workflow" : "Resume workflow"
                  }
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {status === "active"
                ? "Pause — triggers stop firing and runs refuse to start"
                : "Resume — triggers fire again"}
            </TooltipContent>
          </Tooltip>
        ) : null}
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

        {!readOnly ? (
          <ValidationSummary errorCount={errorCount} warningCount={warningCount} />
        ) : null}
      </div>

      {!readOnly ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Undo / Redo — full buttons on sm+, overflow menu on xs. */}
          <div className="hidden items-center sm:flex">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className="size-9"
                  aria-label="Undo"
                >
                  <Undo2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Undo · ⌘Z</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={onRedo}
                  disabled={!canRedo}
                  className="size-9"
                  aria-label="Redo"
                >
                  <Redo2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Redo · ⌘⇧Z</TooltipContent>
            </Tooltip>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 sm:hidden"
                aria-label="More actions"
              >
                <MoreVertical className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onClick={onUndo} disabled={!canUndo}>
                <Undo2 className="size-4" />
                Undo
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRedo} disabled={!canRedo}>
                <Redo2 className="size-4" />
                Redo
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onTestRun} disabled={testing}>
                {testing ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Play className="size-4" aria-hidden />
                )}
                Test run
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
    </TooltipProvider>
  );
}

/** Compact validation pill — green when clean, amber for warnings, red for errors. */
function ValidationSummary({
  errorCount,
  warningCount,
}: {
  errorCount: number;
  warningCount: number;
}) {
  if (errorCount === 0 && warningCount === 0) {
    return (
      <span
        role="status"
        className="hidden items-center gap-1 rounded-full bg-[var(--chart-4)]/12 px-2 py-0.5 text-[10px] font-medium text-[var(--chart-4)] lg:inline-flex"
      >
        <CircleCheck className="size-3" aria-hidden />
        Valid
      </span>
    );
  }
  const label =
    errorCount > 0
      ? `${errorCount} ${errorCount === 1 ? "error" : "errors"}`
      : `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`;
  const detail =
    errorCount > 0 && warningCount > 0
      ? `${errorCount} error${errorCount === 1 ? "" : "s"}, ${warningCount} warning${warningCount === 1 ? "" : "s"}`
      : label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="status"
          className={cn(
            "hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium md:inline-flex",
            errorCount > 0
              ? "bg-destructive/12 text-destructive"
              : "bg-primary/12 text-primary",
          )}
        >
          {errorCount > 0 ? (
            <CircleX className="size-3" aria-hidden />
          ) : (
            <TriangleAlert className="size-3" aria-hidden />
          )}
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent>{detail} — hover a flagged node for details</TooltipContent>
    </Tooltip>
  );
}

export default WorkflowToolbar;
