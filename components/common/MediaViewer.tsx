"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  FileText,
  FileArchive,
  FileSpreadsheet,
  FileAudio,
  FileVideo,
  FileImage,
  File as FileIcon,
  Loader2,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useMediaViewerStore, type MediaItem } from "@/lib/stores/mediaViewerStore";

// ---------------------------------------------------------------------------
// MediaViewer — the global full-screen lightbox. Opened from anywhere via
// `useMediaViewerStore.getState().openMedia(items, index)` (or the hook), it
// renders the focused item by kind (image with zoom/pan, video, audio, PDF,
// generic file card), with prev/next across the gallery, a thumbnail strip,
// keyboard navigation, and in-app download — media never leaves the app.
// Mounted once in `components/providers.tsx`.
// ---------------------------------------------------------------------------

type MediaKind = "image" | "video" | "audio" | "pdf" | "file";

export function mediaKind(mime: string): MediaKind {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf") return "pdf";
  return "file";
}

const FILE_ICON: Array<[RegExp, LucideIcon]> = [
  [/^image\//, FileImage],
  [/^video\//, FileVideo],
  [/^audio\//, FileAudio],
  [/zip|tar|gzip|compressed/, FileArchive],
  [/spreadsheet|excel|csv/, FileSpreadsheet],
  [/pdf|text|document|word/, FileText],
];

export function fileIconFor(mime: string): LucideIcon {
  for (const [re, icon] of FILE_ICON) if (re.test(mime)) return icon;
  return FileIcon;
}

/** Render the mime-matched file icon (avoids per-render component aliasing). */
function FileGlyph({ mime, className }: { mime: string; className?: string }) {
  return React.createElement(fileIconFor(mime), { className });
}

function formatBytes(n: number | null | undefined): string | null {
  if (n == null || n <= 0) return null;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Storage URLs are cross-origin, so the anchor `download` attribute is
 * ignored — fetch the blob and download via an object URL instead. */
export async function downloadMediaItem(item: MediaItem) {
  try {
    const res = await fetch(item.url);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = item.name || "download";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    // Last resort: let the browser handle it directly.
    window.open(item.url, "_blank", "noopener,noreferrer");
  }
}

export function MediaViewer() {
  const { open, items, index, close, next, prev, setIndex } = useMediaViewerStore();
  const item = items[index] as MediaItem | undefined;
  const multi = items.length > 1;
  const [downloading, setDownloading] = React.useState(false);

  const handleDownload = React.useCallback(async () => {
    if (!item || downloading) return;
    setDownloading(true);
    try {
      await downloadMediaItem(item);
    } finally {
      setDownloading(false);
    }
  }, [item, downloading]);

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    },
    [next, prev],
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-background/85 duration-200 supports-backdrop-filter:backdrop-blur-lg data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          onKeyDown={onKeyDown}
          // h-dvh (not inset-0 stretch) so the installed PWA never hides the
          // controls behind the iOS home indicator; safe-area padding below.
          className="fixed inset-x-0 top-0 z-[60] flex h-dvh flex-col outline-none data-open:animate-in data-open:fade-in-0 data-open:duration-200 data-closed:animate-out data-closed:fade-out-0"
          style={{
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            {item ? item.name : "Media viewer"}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Full-screen media viewer. Use the left and right arrow keys to move
            between attachments.
          </DialogPrimitive.Description>

          {/* Header — filename, meta, actions. */}
          <div className="flex shrink-0 items-center gap-2 px-3 py-2 sm:px-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {item?.name ?? ""}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {[formatBytes(item?.size), multi ? `${index + 1} / ${items.length}` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <HeaderButton
              label={downloading ? "Downloading…" : "Download"}
              onClick={handleDownload}
            >
              {downloading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
            </HeaderButton>
            {item && (
              <HeaderButton
                label="Open in new tab"
                onClick={() => window.open(item.url, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink className="size-4" />
              </HeaderButton>
            )}
            <DialogPrimitive.Close asChild>
              <HeaderButton label="Close">
                <X className="size-4" />
              </HeaderButton>
            </DialogPrimitive.Close>
          </div>

          {/* Stage — the focused item, with prev/next rails. */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-14">
            {multi && (
              <NavButton side="left" onClick={prev} disabled={index === 0} />
            )}
            {item && <MediaStage key={`${item.url}-${index}`} item={item} onDownload={handleDownload} />}
            {multi && (
              <NavButton
                side="right"
                onClick={next}
                disabled={index === items.length - 1}
              />
            )}
          </div>

          {/* Thumbnail strip — quick jumps across the gallery. */}
          {multi && (
            <div className="flex shrink-0 items-center justify-center gap-1.5 overflow-x-auto px-4 py-2.5">
              {items.map((m, i) => {
                const active = i === index;
                return (
                  <button
                    key={`${m.url}-${i}`}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={m.name}
                    aria-current={active}
                    className={cn(
                      "relative size-12 shrink-0 overflow-hidden rounded-lg ring-1 transition-all",
                      active
                        ? "ring-2 ring-primary"
                        : "opacity-60 ring-border hover:opacity-100",
                    )}
                  >
                    {mediaKind(m.mime) === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-muted/20 text-muted-foreground">
                        <FileGlyph mime={m.mime} className="size-5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const HeaderButton = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<"button"> & { label: string }
>(function HeaderButton({ label, children, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});

function NavButton({
  side,
  onClick,
  disabled,
}: {
  side: "left" | "right";
  onClick: () => void;
  disabled: boolean;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={side === "left" ? "Previous" : "Next"}
      className={cn(
        "absolute top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-background/40 text-foreground ring-1 ring-border backdrop-blur transition-all hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        side === "left" ? "left-2 sm:left-3" : "right-2 sm:right-3",
        disabled && "pointer-events-none opacity-30",
      )}
    >
      <Icon className="size-5" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// MediaStage — renders the focused item by kind.
// ---------------------------------------------------------------------------

function MediaStage({ item, onDownload }: { item: MediaItem; onDownload: () => void }) {
  const kind = mediaKind(item.mime);
  if (kind === "image") return <ImageStage item={item} />;
  if (kind === "video") {
    return (
      <video
        src={item.url}
        controls
        autoPlay
        playsInline
        className="max-h-full max-w-full rounded-xl"
      />
    );
  }
  if (kind === "audio") {
    return (
      <div className="glass-panel flex w-[min(28rem,92vw)] flex-col items-center gap-4 rounded-2xl p-6">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/15 text-primary ring-1 ring-primary/25">
          <FileAudio className="size-7" />
        </span>
        <p className="max-w-full truncate text-sm font-medium text-foreground">
          {item.name}
        </p>
        <audio src={item.url} controls autoPlay className="w-full" />
      </div>
    );
  }
  if (kind === "pdf") {
    return (
      <iframe
        src={item.url}
        title={item.name}
        className="h-full w-full rounded-xl bg-white"
      />
    );
  }
  // Generic file — preview isn't possible, offer download.
  return (
    <div className="glass-panel flex w-[min(24rem,92vw)] flex-col items-center gap-4 rounded-2xl p-8">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted/40 text-muted-foreground ring-1 ring-white/10">
        <FileGlyph mime={item.mime} className="size-7" />
      </span>
      <div className="min-w-0 text-center">
        <p className="max-w-full truncate text-sm font-medium text-foreground">{item.name}</p>
        <p className="text-[11px] text-muted-foreground">
          {formatBytes(item.size) ?? "No preview available"}
        </p>
      </div>
      <button
        type="button"
        onClick={onDownload}
        className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Download className="size-4" />
        Download
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ImageStage — fit-to-screen by default; click or wheel to zoom, drag to pan.
// ---------------------------------------------------------------------------

const MIN_SCALE = 1;
const MAX_SCALE = 5;

function ImageStage({ item }: { item: MediaItem }) {
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const drag = React.useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const moved = React.useRef(false);

  const zoomed = scale > 1;

  const clampOffset = React.useCallback((o: { x: number; y: number }, s: number) => {
    // Loose bound — keep some of the image on screen without measuring it.
    const limit = 600 * (s - 1);
    return {
      x: Math.max(-limit, Math.min(limit, o.x)),
      y: Math.max(-limit, Math.min(limit, o.y)),
    };
  }, []);

  const setZoom = React.useCallback(
    (s: number) => {
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
      setScale(next);
      if (next === 1) setOffset({ x: 0, y: 0 });
      else setOffset((o) => clampOffset(o, next));
    },
    [clampOffset],
  );

  const onWheel = React.useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      setZoom(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    },
    [scale, setZoom],
  );

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent) => {
      moved.current = false;
      if (!zoomed) return;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    },
    [zoomed, offset],
  );

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent) => {
      if (!drag.current) return;
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved.current = true;
      setOffset(
        clampOffset({ x: drag.current.ox + dx, y: drag.current.oy + dy }, scale),
      );
    },
    [scale, clampOffset],
  );

  const onPointerUp = React.useCallback(() => {
    drag.current = null;
  }, []);

  const onClick = React.useCallback(() => {
    if (moved.current) return; // it was a pan, not a click
    setZoom(zoomed ? 1 : 2);
  }, [zoomed, setZoom]);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={item.url}
        alt={item.name}
        draggable={false}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={onClick}
        className={cn(
          "max-h-full max-w-full select-none rounded-lg object-contain transition-transform duration-75",
          zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
        style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
      />
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/50 p-1 ring-1 ring-white/15 backdrop-blur">
        <button
          type="button"
          onClick={() => setZoom(scale / 1.5)}
          aria-label="Zoom out"
          className="flex size-7 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10"
        >
          <ZoomOut className="size-4" />
        </button>
        <span className="min-w-10 text-center text-[11px] tabular-nums text-white/70">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom(scale * 1.5)}
          aria-label="Zoom in"
          className="flex size-7 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10"
        >
          <ZoomIn className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Imperative open — handy outside React render (event handlers, stores). */
export function openMediaViewer(items: MediaItem[], index = 0) {
  useMediaViewerStore.getState().openMedia(items, index);
}

export default MediaViewer;
