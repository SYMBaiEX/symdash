"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ListPlus,
  ListTodo,
  Activity,
  ArrowRightLeft,
  Globe,
  Wrench,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Brain,
  ArrowUpRight,
  Sparkles,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { Id } from "@/convex/_generated/dataModel";
import type { MessagePart } from "./types";
import { Markdown } from "./Markdown";
import { useArtifactViewer } from "@/components/artifacts/ArtifactViewerContext";

// ---------------------------------------------------------------------------
// MessageParts — renders the ordered parts of a rich agent turn, modeled on
// Vercel AI Elements (Tool / Reasoning / Task) but Starlight-native. Tool calls
// arrive already-completed (the backend appends each part on step finish), so
// each tool part is a collapsible card showing the call + its result; a
// create_task call renders as a Task card linking to the new task.
//
// Consecutive *generic* tool calls (web_search, list_tasks, handoffs, …) are
// folded into a single collapsible ToolGroup ("9 Tools Called") so a long run
// of calls reads as one tidy header instead of a stack of rows; the count grows
// live as parts stream in. Rich result cards (Task / Artifact) and reasoning
// break the run and render on their own.
// ---------------------------------------------------------------------------

type ToolPartT = Extract<MessagePart, { type: "tool" }>;

/** A tool that has no bespoke result card, so it folds into a ToolGroup. */
function isGroupableTool(part: MessagePart): part is ToolPartT {
  if (part.type !== "tool") return false;
  // Successful create_task / create_artifact render as their own rich cards.
  if (part.toolName === "create_task" && !part.errorText) return false;
  if (part.toolName === "create_artifact" && !part.errorText) return false;
  return true;
}

type Segment =
  | { kind: "group"; items: ToolPartT[] }
  | { kind: "single"; part: MessagePart };

/** Collapse runs of groupable tool calls into group segments; everything else
 * (rich cards, reasoning, text) stays a standalone single segment. */
function buildSegments(parts: MessagePart[]): Segment[] {
  const segments: Segment[] = [];
  let run: ToolPartT[] = [];
  const flush = () => {
    if (run.length === 0) return;
    // A lone tool reads better as a direct card than a one-item dropdown.
    if (run.length === 1) segments.push({ kind: "single", part: run[0] });
    else segments.push({ kind: "group", items: run });
    run = [];
  };
  for (const part of parts) {
    if (isGroupableTool(part)) {
      run.push(part);
    } else {
      flush();
      segments.push({ kind: "single", part });
    }
  }
  flush();
  return segments;
}

const TOOL_META: Record<string, { icon: LucideIcon; label: string }> = {
  create_task: { icon: ListPlus, label: "Create task" },
  list_tasks: { icon: ListTodo, label: "List tasks" },
  get_task_status: { icon: Activity, label: "Check task" },
  handoff_to_teammate: { icon: ArrowRightLeft, label: "Hand off" },
  web_search: { icon: Globe, label: "Web search" },
  create_artifact: { icon: Sparkles, label: "Create artifact" },
  list_workflows: { icon: ListTodo, label: "List workflows" },
  trigger_workflow: { icon: Activity, label: "Run workflow" },
};

const ARTIFACT_KIND_LABEL: Record<string, string> = {
  report: "Report",
  markdown: "Document",
  html: "Page",
  code: "Code",
  json: "Data",
  text: "Text",
  url: "Link",
};

export function MessageParts({
  parts,
  pending = false,
}: {
  parts: MessagePart[];
  pending?: boolean;
}) {
  const segments = React.useMemo(() => buildSegments(parts), [parts]);
  // The agent is still working, so the final tool run may still be growing —
  // surface a live "running" state on the last group only.
  const lastGroupIdx = segments.reduce(
    (acc, seg, i) => (seg.kind === "group" ? i : acc),
    -1,
  );

  return (
    <div className="flex flex-col items-start gap-1.5">
      {segments.map((seg, i) => {
        if (seg.kind === "group") {
          return (
            <ToolGroup
              key={i}
              items={seg.items}
              running={pending && i === lastGroupIdx}
            />
          );
        }
        const part = seg.part;
        if (part.type === "text") {
          return part.text.trim() ? (
            <div key={i} className="break-words">
              <Markdown>{part.text}</Markdown>
            </div>
          ) : null;
        }
        if (part.type === "reasoning") {
          return <ReasoningPart key={i} text={part.text} />;
        }
        // tool
        if (part.toolName === "create_task" && !part.errorText) {
          return <TaskPart key={i} part={part} />;
        }
        if (part.toolName === "create_artifact" && !part.errorText) {
          return <ArtifactPart key={i} part={part} />;
        }
        return <ToolPart key={i} part={part} />;
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ToolGroup — a collapsible run of generic tool calls. Collapsed it reads as
// "{n} Tools Called" with an aggregate status; expanded it lists each call as
// its own individually-expandable row.
// ---------------------------------------------------------------------------

function ToolGroup({
  items,
  running = false,
}: {
  items: ToolPartT[];
  running?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const errorCount = items.filter(
    (p) => p.state === "output-error" || !!p.errorText,
  ).length;
  const n = items.length;

  return (
    <div
      className={cn(
        // Collapsed, the header hugs its short label so it reads as a compact
        // pill; expanded, it grows to a comfortable width for the call list.
        "glass-inset w-fit max-w-full overflow-hidden rounded-xl",
        open && "min-w-[min(22rem,100%)]",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {running ? (
          <Loader2
            className="size-4 shrink-0 animate-spin text-primary/80"
            aria-hidden
          />
        ) : (
          <Wrench
            className="size-4 shrink-0 text-muted-foreground/80"
            aria-hidden
          />
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground/90">
          {n} {n === 1 ? "Tool" : "Tools"} Called
        </span>
        {running ? (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            running…
          </span>
        ) : errorCount > 0 ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-destructive">
            <AlertTriangle className="size-3.5" />
            {errorCount} failed
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-emerald-400">
            <CheckCircle2 className="size-3.5" /> done
          </span>
        )}
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground/60 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div className="border-t border-border/50">
          {items.map((part, i) => (
            <ToolPart
              key={i}
              part={part}
              nested
              last={i === items.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TaskPart — a create_task result, rendered as a Task card linking to the task.
// ---------------------------------------------------------------------------

function TaskPart({ part }: { part: Extract<MessagePart, { type: "tool" }> }) {
  const params = useParams();
  const companyId = params?.companyId as string | undefined;
  const out = (part.output ?? {}) as {
    title?: string;
    status?: string;
    assignedTo?: string;
    taskId?: string;
  };
  const title = out.title ?? (part.input as { title?: string })?.title ?? "task";
  const status = out.status ?? "created";

  return (
    <div className="glass-inset flex w-fit max-w-[min(34rem,100%)] items-start gap-2.5 rounded-xl px-3 py-2">
      <span
        aria-hidden
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
      >
        <ListPlus className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground break-words">{title}</p>
        <p className="text-[11px] text-muted-foreground break-words">
          {status === "queued"
            ? "Queued to run"
            : status === "waiting_approval"
              ? "Waiting for approval"
              : "Task created"}
          {out.assignedTo ? ` · ${out.assignedTo}` : ""}
        </p>
      </div>
      {companyId && (
        <Link
          href={`/company/${companyId}?view=tasks`}
          className="flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          View
          <ArrowUpRight className="size-3" />
        </Link>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ArtifactPart — a create_artifact result; "Open" loads it in the side viewer.
// ---------------------------------------------------------------------------

function ArtifactPart({ part }: { part: Extract<MessagePart, { type: "tool" }> }) {
  const viewer = useArtifactViewer();
  const out = (part.output ?? {}) as {
    artifactId?: string;
    title?: string;
    kind?: string;
    summary?: string;
  };
  const input = (part.input ?? {}) as { title?: string; kind?: string };
  const title = out.title ?? input.title ?? "Artifact";
  const kind = out.kind ?? input.kind ?? "artifact";
  const kindLabel = ARTIFACT_KIND_LABEL[kind] ?? "Artifact";
  const id = out.artifactId;

  return (
    <div className="glass-inset flex w-fit max-w-[min(34rem,100%)] items-start gap-2.5 rounded-xl px-3 py-2">
      <span
        aria-hidden
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
      >
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground break-words">{title}</p>
        <p className="text-[11px] text-muted-foreground break-words">
          {kindLabel}
          {out.summary ? ` · ${out.summary}` : " · ready to view"}
        </p>
      </div>
      {id && (
        <button
          type="button"
          onClick={() => viewer.openArtifact(id as Id<"artifacts">)}
          className="flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open
          <ArrowUpRight className="size-3" />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ToolPart — a generic collapsible tool call (header + input/output JSON).
// ---------------------------------------------------------------------------

function ToolPart({
  part,
  nested = false,
  last = false,
}: {
  part: Extract<MessagePart, { type: "tool" }>;
  /** Rendered as a row inside a ToolGroup rather than a standalone card. */
  nested?: boolean;
  /** Last row in a group — drop the divider. */
  last?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const meta = TOOL_META[part.toolName] ?? { icon: Wrench, label: part.toolName };
  const Icon = meta.icon;
  const isError = part.state === "output-error" || !!part.errorText;

  return (
    <div
      className={cn(
        nested
          ? !last && "border-b border-border/40"
          : cn(
              "glass-inset w-fit max-w-full overflow-hidden rounded-xl",
              open && "min-w-[min(22rem,100%)]",
            ),
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground/80" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground/90">
          {meta.label}
        </span>
        {isError ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-destructive">
            <AlertTriangle className="size-3.5" /> error
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-emerald-400">
            <CheckCircle2 className="size-3.5" /> done
          </span>
        )}
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground/60 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-2 border-t border-border/50 px-3 py-2">
          <JsonBlock label="Input" value={part.input} />
          {isError ? (
            <JsonBlock label="Error" value={part.errorText} tone="error" />
          ) : (
            <JsonBlock label="Result" value={part.output} />
          )}
        </div>
      )}
    </div>
  );
}

function JsonBlock({
  label,
  value,
  tone,
}: {
  label: string;
  value: unknown;
  tone?: "error";
}) {
  if (value === undefined || value === null) return null;
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <div>
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
        {label}
      </p>
      <pre
        className={cn(
          "max-h-44 overflow-auto rounded-lg bg-background/60 p-2 text-[11px] leading-relaxed",
          tone === "error" ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {text}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ReasoningPart — a collapsible "thinking" block.
// ---------------------------------------------------------------------------

function ReasoningPart({ text }: { text: string }) {
  const [open, setOpen] = React.useState(false);
  if (!text.trim()) return null;
  return (
    <div className="glass-inset overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Brain className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
        <span className="min-w-0 flex-1">Reasoning</span>
        <ChevronRight
          className={cn(
            "size-4 shrink-0 transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <p className="whitespace-pre-wrap break-words border-t border-border/50 px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">
          {text}
        </p>
      )}
    </div>
  );
}

export default MessageParts;
