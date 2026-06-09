"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip, X, Loader2, FileText, AlertCircle } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

/**
 * Client-side media uploads for the chat composers (DMs, groups, channels).
 *
 * `useAttachmentUploads()` manages a tray of pending files: each is POSTed to a
 * one-shot Convex storage URL, its `storageId` captured, and image/video
 * dimensions sniffed so bubbles can reserve the media footprint up front. `attachmentsPayload()` returns the metadata to
 * hand to a send mutation. Pairs with <AttachButton> (paperclip + hidden input,
 * also handles paste/drop) and <AttachmentTray> (preview strip).
 */

const MAX_FILES = 10;
const MAX_BYTES = 25 * 1024 * 1024; // 25 MB per file

export interface UploadItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  status: "uploading" | "done" | "error";
  previewUrl?: string;
  storageId?: Id<"_storage">;
  width?: number;
  height?: number;
}

export interface AttachmentMeta {
  storageId: Id<"_storage">;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
}

function mediaSize(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        resolve(null);
        URL.revokeObjectURL(url);
      };
      img.src = url;
      return;
    }
    if (file.type.startsWith("video/")) {
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        resolve(
          video.videoWidth > 0
            ? { width: video.videoWidth, height: video.videoHeight }
            : null,
        );
        URL.revokeObjectURL(url);
      };
      video.onerror = () => {
        resolve(null);
        URL.revokeObjectURL(url);
      };
      video.src = url;
      return;
    }
    resolve(null);
  });
}

export function useAttachmentUploads() {
  const generateUploadUrl = useMutation(api.uploads.generateUploadUrl);
  const [items, setItems] = React.useState<UploadItem[]>([]);
  const previewUrls = React.useRef<Set<string>>(new Set());

  const update = React.useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const addFiles = React.useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      // Track admitted files locally — the setItems updater can't tell the
      // loop to stop, and uploading past the cap would orphan storage blobs.
      let admitted = items.length;
      for (const file of list) {
        if (admitted >= MAX_FILES) {
          toast.error(`Up to ${MAX_FILES} files per message.`);
          break;
        }
        if (file.size > MAX_BYTES) {
          toast.error(`${file.name} is over the 25 MB limit.`);
          continue;
        }
        admitted += 1;

        const id =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${file.name}`;
        const isImage = file.type.startsWith("image/");
        const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
        if (previewUrl) previewUrls.current.add(previewUrl);

        setItems((prev) => [
          ...prev,
          {
            id,
            name: file.name,
            mime: file.type || "application/octet-stream",
            size: file.size,
            status: "uploading",
            previewUrl,
          },
        ]);

        try {
          const dims = await mediaSize(file);
          const url = await generateUploadUrl();
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": file.type || "application/octet-stream" },
            body: file,
          });
          if (!res.ok) throw new Error("upload failed");
          const { storageId } = (await res.json()) as {
            storageId: Id<"_storage">;
          };
          update(id, {
            status: "done",
            storageId,
            ...(dims ?? {}),
          });
        } catch {
          update(id, { status: "error" });
        }
      }
    },
    [generateUploadUrl, update, items.length],
  );

  const removeItem = React.useCallback((id: string) => {
    setItems((prev) => {
      const item = prev.find((it) => it.id === id);
      if (item?.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
        previewUrls.current.delete(item.previewUrl);
      }
      return prev.filter((it) => it.id !== id);
    });
  }, []);

  const clear = React.useCallback(() => {
    previewUrls.current.forEach((u) => URL.revokeObjectURL(u));
    previewUrls.current.clear();
    setItems([]);
  }, []);

  // Revoke any lingering object URLs on unmount.
  React.useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const attachmentsPayload = React.useCallback((): AttachmentMeta[] => {
    return items
      .filter((it) => it.status === "done" && it.storageId)
      .map((it) => ({
        storageId: it.storageId as Id<"_storage">,
        name: it.name,
        mime: it.mime,
        size: it.size,
        ...(it.width ? { width: it.width } : {}),
        ...(it.height ? { height: it.height } : {}),
      }));
  }, [items]);

  const uploading = items.some((it) => it.status === "uploading");
  const hasReady = items.some((it) => it.status === "done");

  return {
    items,
    addFiles,
    removeItem,
    clear,
    uploading,
    hasReady,
    attachmentsPayload,
  };
}

export function AttachButton({
  onFiles,
  disabled,
  className,
}: {
  onFiles: (files: FileList | File[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        aria-label="Attach files"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors",
          "hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:cursor-not-allowed disabled:opacity-40",
          className,
        )}
      >
        <Paperclip className="size-4" />
      </button>
    </>
  );
}

export function AttachmentTray({
  items,
  onRemove,
}: {
  items: UploadItem[];
  onRemove: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 px-1 pb-2">
      {items.map((it) => (
        <div
          key={it.id}
          className="group relative flex items-center gap-2 overflow-hidden rounded-xl"
        >
          {it.previewUrl ? (
            <span className="relative block size-16 overflow-hidden rounded-xl ring-1 ring-border/50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={it.previewUrl}
                alt={it.name}
                className="size-full object-cover"
              />
              {it.status !== "done" && (
                <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                  {it.status === "error" ? (
                    <AlertCircle className="size-5 text-destructive" />
                  ) : (
                    <Loader2 className="size-5 animate-spin text-foreground" />
                  )}
                </span>
              )}
            </span>
          ) : (
            <span className="glass-inset flex h-16 max-w-[12rem] items-center gap-2 rounded-xl px-3">
              {it.status === "uploading" ? (
                <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
              ) : it.status === "error" ? (
                <AlertCircle className="size-4 shrink-0 text-destructive" />
              ) : (
                <FileText className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 truncate text-xs text-foreground">
                {it.name}
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={() => onRemove(it.id)}
            aria-label={`Remove ${it.name}`}
            className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-background/80 text-foreground opacity-0 transition-opacity hover:bg-background group-hover:opacity-100"
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
