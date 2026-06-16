"use client";

/**
 * EmojiSection — Server Settings → Emoji. Upload + name custom emoji (admins),
 * shown in a grid; each is usable in chat as `:name:`. Backed by api.emoji.*.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { Smile, Trash2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

interface EmojiRow {
  id: Id<"companyEmoji">;
  name: string;
  url: string;
  createdAt: number;
}

export function EmojiSection({
  companyId,
  canManage,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
}) {
  const emoji = useQuery(api.emoji.listEmoji, { companyId }) as
    | EmojiRow[]
    | undefined;
  const generateUploadUrl = useMutation(api.emoji.generateEmojiUploadUrl);
  const createEmoji = useMutation(api.emoji.createEmoji);
  const deleteEmoji = useMutation(api.emoji.deleteEmoji);

  const [name, setName] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!clean) {
      toast.error("Name the emoji first (letters, numbers, _).");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    setUploading(true);
    try {
      const url = await generateUploadUrl({ companyId });
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) throw new Error("upload failed");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await createEmoji({ companyId, name: clean, storageId });
      toast.success(`:${clean}: added`);
      setName("");
    } catch {
      toast.error("Couldn't add that emoji.");
    } finally {
      setUploading(false);
    }
  };

  const loading = emoji === undefined;
  const count = (emoji ?? []).length;

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              Emoji name
            </label>
            <div className="glass-inset flex h-10 items-center rounded-xl px-3">
              <span className="text-sm text-muted-foreground">:</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={32}
                placeholder="party_blob"
                className="h-full min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
              />
              <span className="text-sm text-muted-foreground">:</span>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => void onUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || !name.trim()}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary/12 px-3.5 text-sm font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="size-4" aria-hidden />
            )}
            Upload
          </button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {loading ? "Loading emoji…" : `${count} custom emoji`}
      </p>

      {loading ? (
        <div className="grid grid-cols-6 gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-square animate-pulse rounded-xl bg-muted/30" aria-hidden />
          ))}
        </div>
      ) : count === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/60 px-3 py-10 text-center">
          <Smile className="size-5 text-muted-foreground/50" aria-hidden />
          <span className="text-xs text-muted-foreground">
            No custom emoji yet.
          </span>
        </div>
      ) : (
        <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {(emoji ?? []).map((e) => (
            <li
              key={String(e.id)}
              className="group/emoji relative flex flex-col items-center gap-1 rounded-xl bg-muted/15 p-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={e.url} alt={`:${e.name}:`} className="size-8 object-contain" />
              <span className="w-full truncate text-center text-[10px] text-muted-foreground">
                :{e.name}:
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={() =>
                    void deleteEmoji({ emojiId: e.id })
                      .then(() => toast.success(`:${e.name}: removed`))
                      .catch(() => toast.error("Couldn't remove it."))
                  }
                  aria-label={`Delete :${e.name}:`}
                  className="absolute right-1 top-1 hidden size-5 items-center justify-center rounded-md bg-background/80 text-muted-foreground hover:text-destructive group-hover/emoji:flex"
                >
                  <Trash2 className="size-3" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default EmojiSection;
