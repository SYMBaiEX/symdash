"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/chat/Markdown";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useArtifactViewer } from "./ArtifactViewerContext";
import { useArtifactStore } from "@/lib/stores/artifactStore";
import { GenerativeArtifact } from "./GenerativeArtifact";
import { parseGenerativeUiDocument } from "@/lib/generative-ui";

/**
 * ArtifactsPanel — the right-pane artifact viewer (replaces the members list).
 *
 * It is both a browser (a list of the company's recent artifacts) and a viewer
 * (the selected artifact rendered by kind). Agents create artifacts via the
 * `create_artifact` tool; this panel displays them and offers download + export.
 *
 * Security: agent-authored HTML renders in a sandboxed iframe with NO
 * `allow-same-origin`, so its scripts run in a null origin and cannot touch the
 * app's cookies/session/DOM. The "built-in browser" (url artifacts) frames
 * external sites cross-origin with `referrerpolicy=no-referrer`, and always
 * offers an open-in-new-tab fallback for sites that refuse to be framed.
 */

type ArtifactDoc = {
  _id: Id<"artifacts">;
  companyId: Id<"companies">;
  kind: string;
  title: string;
  content?: string | null;
  url?: string | null;
  storageId?: Id<"_storage"> | null;
  mimeType?: string | null;
  meta?: Record<string, unknown> | null;
  createdAt: number;
};

type ArtifactRow = ArtifactDoc;

const KIND_META: Record<string, { icon: Lucide.LucideIcon; label: string }> = {
  component: { icon: Lucide.LayoutDashboard, label: "Interactive view" },
  report: { icon: Lucide.FileText, label: "Report" },
  markdown: { icon: Lucide.FileText, label: "Document" },
  html: { icon: Lucide.LayoutTemplate, label: "Page" },
  code: { icon: Lucide.Code2, label: "Code" },
  json: { icon: Lucide.Braces, label: "Data" },
  text: { icon: Lucide.AlignLeft, label: "Text" },
  url: { icon: Lucide.Globe, label: "Link" },
  image: { icon: Lucide.Image, label: "Image" },
  file: { icon: Lucide.File, label: "File" },
  listing: { icon: Lucide.Tag, label: "Listing" },
  design: { icon: Lucide.Palette, label: "Design" },
};

function kindMeta(kind: string) {
  return KIND_META[kind] ?? { icon: Lucide.FileText, label: kind };
}

const DOWNLOAD_EXT: Record<string, string> = {
  component: "json",
  markdown: "md",
  report: "md",
  html: "html",
  json: "json",
  text: "txt",
  code: "txt",
};

const CODE_EXT: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  tsx: "tsx",
  jsx: "jsx",
  python: "py",
  rust: "rs",
  go: "go",
  json: "json",
  html: "html",
  css: "css",
  bash: "sh",
  shell: "sh",
  sql: "sql",
};

function isFullHtml(s: string): boolean {
  return /<!doctype/i.test(s) || /<html[\s>]/i.test(s);
}

/** Wrap an HTML fragment in a dark-themed shell so agent pages look decent. */
function htmlSrcDoc(content: string): string {
  if (isFullHtml(content)) return content;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:dark}
html,body{margin:0;background:#0b0e14;color:#e6e9ef;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:16px;line-height:1.55}
a{color:#8ab4ff}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #2a2f3a;padding:6px 9px;text-align:left}
img,canvas,svg{max-width:100%}
h1,h2,h3{font-weight:600}
</style></head><body>${content}</body></html>`;
}

const PRINT_CSS = `*{box-sizing:border-box}
body{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;margin:32px;line-height:1.55;font-size:13px}
h1,h2,h3,h4{font-weight:600;margin:1.1em 0 .4em;line-height:1.25}
h1{font-size:20px}h2{font-size:17px}h3{font-size:15px}h4{font-size:13px}
p,ul,ol{margin:.5em 0}ul,ol{padding-left:1.4em}
a{color:#1a56db;text-decoration:underline}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#f3f4f6;padding:.1em .3em;border-radius:4px;font-size:.9em}
pre{background:#f6f8fa;padding:12px;border-radius:8px;overflow:auto;font-size:12px;white-space:pre-wrap;word-break:break-word}
pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:.6em 0}
th,td{border:1px solid #d0d7de;padding:6px 9px;text-align:left}th{background:#f3f4f6}
blockquote{border-left:3px solid #d0d7de;margin:.6em 0;padding-left:12px;color:#57606a}
img{max-width:100%}`;

function escapeHtml(s: string): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  };
  return s.replace(/[&<>"]/g, (c) => map[c] ?? c);
}

function downloadText(name: string, mime: string, text: string) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "artifact"
  );
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export function ArtifactsPanel({
  companyId,
  resizable = false,
  embedded = false,
}: {
  companyId: Id<"companies">;
  resizable?: boolean;
  /** When hosted inside a Sheet, the Sheet supplies the glass chrome + width. */
  embedded?: boolean;
}) {
  const viewer = useArtifactViewer();
  const { activeId } = viewer;

  // Resizable width (desktop only) lives in the artifact store (persisted there),
  // so the panel restores its size and shares one source of truth.
  const width = useArtifactStore((s) => s.panelWidth);
  const setWidth = useArtifactStore((s) => s.setPanelWidth);

  const drag = React.useRef<{ startX: number; startW: number } | null>(null);
  const onHandleDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startW: width };
  };
  const onHandleMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const delta = drag.current.startX - e.clientX; // drag left → wider
    setWidth(drag.current.startW + delta); // store clamps
  };
  const onHandleUp = (e: React.PointerEvent) => {
    drag.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* no-op */
    }
  };
  const onHandleKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setWidth(width + 24); // store clamps
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setWidth(width - 24); // store clamps
    }
  };

  return (
    <aside
      aria-label="Artifacts"
      className={cn(
        "relative flex h-full min-h-0 flex-col overflow-hidden",
        embedded
          ? "w-full"
          : cn(
              "glass-panel rounded-2xl",
              resizable ? "shrink-0" : "w-[88vw] max-w-[30rem]",
            ),
      )}
      style={!embedded && resizable ? { width } : undefined}
    >
      {resizable && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize artifacts panel"
          tabIndex={0}
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onKeyDown={onHandleKey}
          className="group absolute left-0 top-0 z-10 flex h-full w-2 -translate-x-1/2 cursor-col-resize items-center justify-center focus-visible:outline-none"
        >
          <span className="h-10 w-1 rounded-full bg-border/70 transition-colors group-hover:bg-primary/70 group-focus-visible:bg-primary" />
        </div>
      )}

      {activeId ? (
        <ArtifactDetail
          artifactId={activeId}
          onBack={viewer.openList}
          onClose={viewer.close}
        />
      ) : (
        <ArtifactList
          companyId={companyId}
          onSelect={viewer.openArtifact}
          onClose={viewer.close}
        />
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// List (browse)
// ---------------------------------------------------------------------------

function ArtifactList({
  companyId,
  onSelect,
  onClose,
}: {
  companyId: Id<"companies">;
  onSelect: (id: Id<"artifacts">) => void;
  onClose: () => void;
}) {
  const artifacts = useQuery(api.artifacts.listByCompany, {
    companyId,
    limit: 60,
  }) as ArtifactRow[] | undefined;

  const loading = artifacts === undefined;

  return (
    <>
      <PanelHeader title="Artifacts" onClose={onClose} />
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1.5 p-2">
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-14 animate-pulse rounded-xl border border-white/[0.05] bg-white/[0.03]"
              />
            ))
          ) : artifacts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
              <Lucide.Sparkles
                className="size-6 text-muted-foreground/50"
                aria-hidden
              />
              <p className="text-sm text-muted-foreground">No artifacts yet.</p>
              <p className="max-w-[16rem] text-xs text-muted-foreground/70">
                Ask an agent to build a report, page, chart, or document and it
                will appear here.
              </p>
            </div>
          ) : (
            artifacts.map((a) => {
              const M = kindMeta(a.kind);
              const summary =
                (a.meta?.summary as string | undefined) ??
                (a.content ? a.content.replace(/[#*`>\-\n]+/g, " ").trim() : a.url ?? "");
              return (
                <button
                  key={a._id}
                  type="button"
                  onClick={() => onSelect(a._id)}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-primary/30 hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/20">
                    <M.icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {a.title}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {M.label}
                      {summary ? ` · ${summary}` : ""}
                    </span>
                  </span>
                  <Lucide.ChevronRight
                    className="size-4 shrink-0 text-muted-foreground/50"
                    aria-hidden
                  />
                </button>
              );
            })
          )}
        </div>
      </ScrollArea>
    </>
  );
}

// ---------------------------------------------------------------------------
// Detail (viewer)
// ---------------------------------------------------------------------------

function ArtifactDetail({
  artifactId,
  onBack,
  onClose,
}: {
  artifactId: Id<"artifacts">;
  onBack: () => void;
  onClose: () => void;
}) {
  const artifact = useQuery(api.artifacts.get, { artifactId }) as
    | ArtifactDoc
    | null
    | undefined;
  const fileUrl = useQuery(
    api.artifacts.fileUrl,
    artifact?.storageId ? { artifactId } : "skip",
  ) as string | null | undefined;
  const deleteArtifact = useMutation(api.artifacts.deleteArtifact);

  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loading = artifact === undefined;
  const missing = artifact === null;
  const kind = artifact?.kind ?? "text";
  const M = kindMeta(kind);

  // ---- actions ----------------------------------------------------------
  const copy = React.useCallback(async () => {
    if (!artifact) return;
    const text = artifact.content ?? artifact.url ?? "";
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied to clipboard.");
    } catch {
      toast.error("Couldn’t copy.");
    }
  }, [artifact]);

  const download = React.useCallback(() => {
    if (!artifact) return;
    // Stored file / image → open the signed URL.
    if (artifact.storageId && fileUrl) {
      const a = document.createElement("a");
      a.href = fileUrl;
      a.download = artifact.title || "file";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (artifact.kind === "url" && artifact.url) {
      void navigator.clipboard?.writeText(artifact.url);
      toast.success("Link copied.");
      return;
    }
    const text = artifact.content ?? "";
    if (!text) return;
    const lang = (artifact.meta?.language as string | undefined)?.toLowerCase();
    const ext =
      artifact.kind === "code"
        ? (lang && CODE_EXT[lang]) || "txt"
        : DOWNLOAD_EXT[artifact.kind] ?? "txt";
    const mime = artifact.mimeType ?? "text/plain";
    downloadText(`${slugify(artifact.title)}.${ext}`, mime, text);
  }, [artifact, fileUrl]);

  const exportOrOpen = React.useCallback(() => {
    if (!artifact) return;
    // HTML / url → open the live page in a new tab (printable there).
    if (artifact.kind === "html" && artifact.content) {
      // Open agent-authored HTML in a SANDBOXED, null-origin iframe inside the
      // new tab — never as a top-level same-origin document, where its scripts
      // would run at the app origin (session/cookie theft). The outer wrapper
      // page carries no script of its own; the artifact runs only inside the
      // sandbox (no allow-same-origin), matching the inline preview.
      const inner = htmlSrcDoc(artifact.content);
      const wrapper =
        `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(
          artifact.title,
        )}</title><style>html,body{margin:0;height:100%}iframe{border:0;display:block;width:100%;height:100vh}</style></head>` +
        `<body><iframe sandbox="allow-scripts allow-popups allow-forms allow-modals" referrerpolicy="no-referrer" srcdoc="${escapeHtml(
          inner,
        )}"></iframe></body></html>`;
      const blob = new Blob([wrapper], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return;
    }
    if (artifact.kind === "url" && artifact.url) {
      window.open(artifact.url, "_blank", "noopener,noreferrer");
      return;
    }
    // Everything rendered in our DOM → print the rendered content to PDF via a
    // HIDDEN IFRAME (not window.open) so pop-up blockers never intercept it —
    // the old popup path silently failed for most users. The iframe prints its
    // own document and is torn down after `afterprint` (or a fallback timeout).
    const node = contentRef.current;
    if (!node) return;
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    // Defense-in-depth: the printed markup is already script-free (React-escaped
    // code/JSON, and Markdown renders with NO raw HTML — see chat/Markdown.tsx),
    // but sandbox the print frame anyway. allow-same-origin lets us write +
    // print it; allow-modals shows the print dialog; NO allow-scripts means any
    // injected <script>/onerror can never execute.
    iframe.setAttribute("sandbox", "allow-same-origin allow-modals");
    iframe.style.cssText =
      "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      toast.error("Couldn’t open the print view.");
      return;
    }
    const cleanup = () => {
      if (iframe.parentNode) iframe.remove();
    };
    doc.open();
    doc.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(
        artifact.title,
      )}</title><style>${PRINT_CSS}</style></head><body>${node.innerHTML}</body></html>`,
    );
    doc.close();
    const run = () => {
      const cw = iframe.contentWindow;
      if (!cw) return cleanup();
      cw.addEventListener("afterprint", cleanup, { once: true });
      try {
        cw.focus();
        cw.print();
      } catch {
        cleanup();
      }
      // Fallback teardown if `afterprint` never fires (varies by browser).
      setTimeout(cleanup, 60_000);
    };
    // Let images/fonts in the cloned markup settle before printing.
    if (doc.readyState === "complete") setTimeout(run, 150);
    else
      iframe.addEventListener("load", () => setTimeout(run, 150), { once: true });
  }, [artifact]);

  const remove = React.useCallback(async () => {
    setBusy(true);
    try {
      await deleteArtifact({ artifactId });
      toast.success("Artifact deleted.");
      onBack();
    } catch (err) {
      toast.error("Couldn’t delete", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }, [deleteArtifact, artifactId, onBack]);

  const isUrl = kind === "url";
  const isHtml = kind === "html";
  const exportLabel = isHtml || isUrl ? "Open" : "PDF";
  const ExportIcon = isHtml || isUrl ? Lucide.ExternalLink : Lucide.Printer;

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to artifacts"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lucide.ChevronLeft className="size-4" aria-hidden />
        </button>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/20">
          <M.icon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {artifact?.title ?? (loading ? "Loading…" : "Artifact")}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">{M.label}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close artifacts"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lucide.X className="size-4" aria-hidden />
        </button>
      </div>

      {/* Toolbar */}
      {artifact && (
        <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1.5">
          {!isUrl && (
            <ToolbarButton onClick={copy} icon={Lucide.Copy} label="Copy" />
          )}
          <ToolbarButton
            onClick={download}
            icon={isUrl ? Lucide.Link2 : Lucide.Download}
            label={isUrl ? "Copy link" : "Download"}
          />
          <ToolbarButton
            onClick={exportOrOpen}
            icon={ExportIcon}
            label={exportLabel}
          />
          <div className="flex-1" />
          <ToolbarButton
            onClick={remove}
            icon={busy ? Lucide.Loader2 : Lucide.Trash2}
            label="Delete"
            danger
            spinning={busy}
          />
        </div>
      )}

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4">
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted/40" />
            <div className="h-3 w-full animate-pulse rounded bg-muted/30" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-muted/30" />
            <div className="h-40 w-full animate-pulse rounded-lg bg-muted/20" />
          </div>
        ) : missing ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <Lucide.FileX className="size-6 text-muted-foreground/50" aria-hidden />
            <p className="text-sm text-muted-foreground">
              This artifact is no longer available.
            </p>
          </div>
        ) : (
          <ArtifactBody
            artifact={artifact}
            fileUrl={fileUrl ?? null}
            contentRef={contentRef}
          />
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Body — render the artifact by kind
// ---------------------------------------------------------------------------

function ArtifactBody({
  artifact,
  fileUrl,
  contentRef,
}: {
  artifact: ArtifactDoc;
  fileUrl: string | null;
  contentRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { kind } = artifact;
  const content = artifact.content ?? "";

  // Built-in browser (url artifacts) — own UI with an address bar. Keyed by the
  // artifact url so switching artifacts remounts it with the new address.
  if (kind === "url") {
    return <BrowserFrame key={artifact.url ?? "blank"} initialUrl={artifact.url ?? ""} />;
  }

  // Declarative generative UI — schema-validated and rendered only through the
  // allowlisted SYMDash component set. No model-authored code is executed.
  if (kind === "component") {
    const parsed = parseGenerativeUiDocument(content);
    return (
      <ScrollArea className="h-full">
        <div ref={contentRef} className="p-3 sm:p-4">
          {parsed.success ? (
            <GenerativeArtifact
              document={parsed.data}
              showHeader={false}
              className="border-0 bg-transparent shadow-none"
            />
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-3 text-sm text-amber-200">
              <Lucide.AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                This component could not be rendered safely. {parsed.error}
              </span>
            </div>
          )}
        </div>
      </ScrollArea>
    );
  }

  // Agent HTML — sandboxed, null-origin iframe (no allow-same-origin).
  if (kind === "html") {
    return (
      <iframe
        title={artifact.title}
        srcDoc={htmlSrcDoc(content)}
        sandbox="allow-scripts allow-popups allow-forms allow-modals"
        referrerPolicy="no-referrer"
        className="h-full w-full border-0 bg-white"
      />
    );
  }

  // Stored image (or image by url).
  if (kind === "image") {
    const src = fileUrl ?? artifact.url ?? (content.startsWith("data:") ? content : null);
    return (
      <ScrollArea className="h-full">
        <div className="flex items-center justify-center p-4">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={artifact.title}
              className="max-h-full max-w-full rounded-lg"
            />
          ) : (
            <p className="p-8 text-sm text-muted-foreground">No image.</p>
          )}
        </div>
      </ScrollArea>
    );
  }

  // Stored binary file with no inline renderer → download card.
  if (kind === "file" || (artifact.storageId && !content)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
          <Lucide.File className="size-6" aria-hidden />
        </span>
        <p className="text-sm font-medium text-foreground">{artifact.title}</p>
        {artifact.mimeType && (
          <p className="font-mono text-[11px] text-muted-foreground">
            {artifact.mimeType}
          </p>
        )}
        {fileUrl && (
          <a
            href={fileUrl}
            target="_blank"
            rel="noopener noreferrer"
            download={artifact.title}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary/12 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Lucide.Download className="size-4" aria-hidden />
            Download
          </a>
        )}
      </div>
    );
  }

  // Code → monospace block (with language label).
  if (kind === "code") {
    const lang = artifact.meta?.language as string | undefined;
    return (
      <ScrollArea className="h-full">
        <div ref={contentRef} className="p-3">
          {lang && (
            <div className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto rounded-lg bg-background/60 p-3 font-mono text-xs leading-relaxed text-foreground/90">
            <code>{content}</code>
          </pre>
        </div>
      </ScrollArea>
    );
  }

  // JSON → pretty-printed.
  if (kind === "json") {
    let pretty = content;
    try {
      pretty = JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      /* show raw */
    }
    return (
      <ScrollArea className="h-full">
        <div ref={contentRef} className="p-3">
          <pre className="overflow-x-auto rounded-lg bg-background/60 p-3 font-mono text-xs leading-relaxed text-foreground/90">
            <code>{pretty}</code>
          </pre>
        </div>
      </ScrollArea>
    );
  }

  // markdown / report / text / listing / design / default → Markdown.
  return (
    <ScrollArea className="h-full">
      <div ref={contentRef} className="px-4 py-3">
        <Markdown>{content}</Markdown>
      </div>
    </ScrollArea>
  );
}

// ---------------------------------------------------------------------------
// Built-in browser
// ---------------------------------------------------------------------------

function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function BrowserFrame({ initialUrl }: { initialUrl: string }) {
  // Simple history stack: back/forward navigate within it; navigating to a new
  // URL pushes a new entry (truncating any forward history, browser-style).
  const [history, setHistory] = React.useState<string[]>(
    initialUrl ? [initialUrl] : [],
  );
  const [histIdx, setHistIdx] = React.useState(0);
  const url = history[histIdx] ?? "";
  const [draft, setDraft] = React.useState(url);
  const [nonce, setNonce] = React.useState(0);

  // Sync the address bar when history navigation (back/forward) changes the url.
  // Render-time adjustment (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevUrl, setPrevUrl] = React.useState(url);
  if (url !== prevUrl) {
    setPrevUrl(url);
    setDraft(url);
  }

  const navigate = (next: string) => {
    setHistory((h) => {
      const truncated = h.slice(0, histIdx + 1);
      return [...truncated, next];
    });
    setHistIdx((i) => i + 1);
    setDraft(next);
    setNonce((n) => n + 1);
  };

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const next = normalizeUrl(draft);
    if (!next) {
      toast.error("Enter a valid http(s) URL.");
      return;
    }
    if (next === url) {
      // Reload same URL.
      setNonce((n) => n + 1);
      return;
    }
    navigate(next);
  };

  const canBack = histIdx > 0;
  const canForward = histIdx < history.length - 1;

  const goBack = () => {
    if (canBack) setHistIdx((i) => i - 1);
  };
  const goForward = () => {
    if (canForward) setHistIdx((i) => i + 1);
  };

  const navBtnCls =
    "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30";

  return (
    <div className="flex h-full flex-col">
      {/* Address bar */}
      <form
        onSubmit={go}
        className="flex items-center gap-1 border-b border-border/60 px-2 py-1.5"
      >
        {/* Back */}
        <button
          type="button"
          onClick={goBack}
          disabled={!canBack}
          aria-label="Back"
          className={navBtnCls}
        >
          <Lucide.ArrowLeft className="size-3.5" aria-hidden />
        </button>
        {/* Forward */}
        <button
          type="button"
          onClick={goForward}
          disabled={!canForward}
          aria-label="Forward"
          className={navBtnCls}
        >
          <Lucide.ArrowRight className="size-3.5" aria-hidden />
        </button>
        {/* Reload */}
        <button
          type="button"
          onClick={() => setNonce((n) => n + 1)}
          aria-label="Reload"
          className={navBtnCls}
        >
          <Lucide.RotateCw className="size-3.5" aria-hidden />
        </button>
        <input
          type="text"
          inputMode="url"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Enter a URL…"
          aria-label="Address"
          spellCheck={false}
          className="glass-inset h-8 min-w-0 flex-1 rounded-lg border border-white/[0.08] px-2.5 font-mono text-[12px] text-foreground placeholder:text-muted-foreground/50 focus:border-primary/45 focus:ring-1 focus:ring-primary/45 focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Go"
          className={navBtnCls}
        >
          <Lucide.CornerDownLeft className="size-3.5" aria-hidden />
        </button>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in new tab"
            className={navBtnCls}
          >
            <Lucide.ExternalLink className="size-3.5" aria-hidden />
          </a>
        )}
      </form>

      {/* Frame */}
      <div className="relative min-h-0 flex-1 bg-white">
        {url ? (
          <iframe
            key={`${url}#${nonce}`}
            title="Built-in browser"
            src={url}
            sandbox="allow-scripts allow-popups allow-forms allow-presentation"
            referrerPolicy="no-referrer"
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            Enter a URL to browse.
          </div>
        )}
        {url && (
          <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/70 px-3 py-1 text-center text-[10px] text-muted-foreground backdrop-blur-sm">
            Some sites block embedding — use{" "}
            <Lucide.ExternalLink className="inline size-2.5" aria-hidden /> to
            open in a new tab.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function PanelHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
      <Lucide.Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
      <h2 className="flex-1 truncate font-heading text-sm font-semibold">
        {title}
      </h2>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close artifacts"
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Lucide.X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

function ToolbarButton({
  onClick,
  icon: Icon,
  label,
  danger,
  spinning,
}: {
  onClick: () => void;
  icon: Lucide.LucideIcon;
  label: string;
  danger?: boolean;
  spinning?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        danger
          ? "text-muted-foreground hover:bg-destructive/12 hover:text-destructive"
          : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
      )}
    >
      <Icon className={cn("size-3.5", spinning && "animate-spin")} aria-hidden />
      <span>{label}</span>
    </button>
  );
}

export default ArtifactsPanel;
