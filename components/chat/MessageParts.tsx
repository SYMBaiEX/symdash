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
  ExternalLink,
  FileText,
  ShieldAlert,
  Search,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { Id } from "@/convex/_generated/dataModel";
import type { MessagePart } from "./types";
import { Markdown } from "./Markdown";
import { useArtifactViewer } from "@/components/artifacts/ArtifactViewerContext";
import { InlineGenerativeArtifact } from "@/components/artifacts/GenerativeArtifact";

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
  component: "Interactive view",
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
  const sources = React.useMemo(
    () =>
      parts.filter(
        (
          part,
        ): part is Extract<
          MessagePart,
          { type: "source-url" | "source-document" }
        > =>
          part.type === "source-url" || part.type === "source-document",
      ),
    [parts],
  );
  const renderParts = React.useMemo(
    () =>
      parts.filter(
        (part) =>
          part.type !== "source-url" && part.type !== "source-document",
      ),
    [parts],
  );
  const segments = React.useMemo(
    () => buildSegments(renderParts),
    [renderParts],
  );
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
          return (
            <ReasoningPart
              key={i}
              text={part.text}
              streaming={part.state === "streaming"}
            />
          );
        }
        if (part.type === "file") {
          return <GeneratedFilePart key={i} part={part} />;
        }
        // Sources are rendered together after the ordered activity parts.
        if (part.type === "source-url" || part.type === "source-document") {
          return null;
        }
        // tool
        if (part.state === "approval-requested") {
          return <ApprovalPart key={i} part={part} />;
        }
        if (part.toolName === "create_task" && !part.errorText) {
          return <TaskPart key={i} part={part} />;
        }
        if (part.toolName === "create_artifact" && !part.errorText) {
          return <ArtifactPart key={i} part={part} />;
        }
        return <ToolPart key={i} part={part} />;
      })}
      {sources.length > 0 && <SourcesPart sources={sources} />}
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
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-primary">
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

  if (kind === "component" && id) {
    return (
      <InlineGenerativeArtifact
        artifactId={id as Id<"artifacts">}
        onOpen={() => viewer.openArtifact(id as Id<"artifacts">)}
      />
    );
  }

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
  const isRunning =
    part.state === "input-streaming" || part.state === "input-available";
  const isError =
    part.state === "output-error" ||
    part.state === "output-denied" ||
    !!part.errorText;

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
        {isRunning ? (
          <Loader2
            className="size-4 shrink-0 animate-spin text-primary/80"
            aria-hidden
          />
        ) : (
          <Icon className="size-4 shrink-0 text-muted-foreground/80" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground/90">
          {part.title ?? meta.label}
        </span>
        {isRunning ? (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            running…
          </span>
        ) : isError ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-destructive">
            <AlertTriangle className="size-3.5" /> error
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-primary">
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
          ) : part.state === "output-available" ? (
            <JsonBlock label="Result" value={part.output} />
          ) : null}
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

function ReasoningPart({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const [open, setOpen] = React.useState(streaming);
  if (!text.trim()) return null;
  return (
    <div className="glass-inset overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {streaming ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-primary/75" aria-hidden />
        ) : (
          <Brain className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
        )}
        <span className="min-w-0 flex-1">
          {streaming ? "Thinking…" : "Reasoning"}
        </span>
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

function ApprovalPart({
  part,
}: {
  part: Extract<MessagePart, { type: "tool" }>;
}) {
  const output = (part.output ?? {}) as {
    message?: string;
    approvalId?: string;
  };
  return (
    <div className="glass-inset flex w-full max-w-md items-start gap-2.5 rounded-xl border border-amber-400/20 px-3 py-2.5">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-400/10 text-amber-300 ring-1 ring-amber-300/25">
        <ShieldAlert className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">Approval required</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {output.message ??
            `${part.title ?? TOOL_META[part.toolName]?.label ?? part.toolName} is waiting for an owner or admin.`}
        </p>
      </div>
      <Link
        href="/approvals"
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-400/10 px-2 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Review
        <ArrowUpRight className="size-3" />
      </Link>
    </div>
  );
}

function SourcesPart({
  sources,
}: {
  sources: Array<
    Extract<MessagePart, { type: "source-url" | "source-document" }>
  >;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="glass-inset w-full max-w-md overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Search className="size-4 shrink-0 text-primary/80" aria-hidden />
        <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground/90">
          {sources.length} {sources.length === 1 ? "source" : "sources"}
        </span>
        <ChevronRight
          className={cn(
            "size-4 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <ol className="space-y-1 border-t border-border/50 p-2">
          {sources.map((source, index) => {
            if (source.type === "source-url") {
              let host = source.url;
              try {
                host = new URL(source.url).hostname.replace(/^www\./, "");
              } catch {
                // Keep the URL as the fallback label.
              }
              return (
                <li key={`${source.sourceId}:${index}`}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[10px] font-semibold text-primary">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground/90">
                        {source.title ?? host}
                      </span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {host}
                      </span>
                    </span>
                    <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                  </a>
                </li>
              );
            }
            return (
              <li
                key={`${source.sourceId}:${index}`}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs"
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-foreground/90">
                  {source.title || source.filename || "Document"}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function GeneratedFilePart({
  part,
}: {
  part: Extract<MessagePart, { type: "file" }>;
}) {
  const isImage = part.mediaType.startsWith("image/");
  if (isImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={part.url}
        alt={part.filename ?? "Generated image"}
        className="max-h-72 max-w-full rounded-xl object-contain ring-1 ring-border/50"
      />
    );
  }
  return (
    <a
      href={part.url}
      target="_blank"
      rel="noopener noreferrer"
      className="glass-inset flex max-w-sm items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <FileText className="size-5 shrink-0 text-primary/80" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {part.filename ?? "Generated file"}
      </span>
      <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
    </a>
  );
}

export default MessageParts;
