"use client";

/**
 * ForumPane — the surface for kind === "forum" channels (Discord forum). Shows a
 * list of posts; opening one reveals the post body + its replies + a reply box.
 * A "New post" form creates a topic. Backed by api.forums.*.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  LayoutList,
  MessageSquare,
  Plus,
  ChevronLeft,
  SendHorizonal,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useChatDraft } from "@/hooks/use-chat-draft";

interface PostRow {
  id: Id<"forumPosts">;
  title: string;
  excerpt: string;
  author: { name: string; avatarUrl: string | null };
  replyCount: number;
  pinned: boolean;
  lastActivityAt: number;
  createdAt: number;
}

function relTime(ts: number): string {
  const d = Date.now() - ts;
  const days = Math.floor(d / 86_400_000);
  if (days >= 1) return `${days}d ago`;
  const hours = Math.floor(d / 3_600_000);
  if (hours >= 1) return `${hours}h ago`;
  const mins = Math.floor(d / 60_000);
  return mins >= 1 ? `${mins}m ago` : "just now";
}

function Avatar({ name }: { name: string }) {
  const hue = agentHue(name);
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
      style={{
        background: `color-mix(in oklch, ${hue} 22%, transparent)`,
        color: hue,
      }}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export function ForumPane({
  roomId,
  roomName,
}: {
  roomId: Id<"chatRooms">;
  roomName: string;
}) {
  const [openPostId, setOpenPostId] = React.useState<Id<"forumPosts"> | null>(
    null,
  );
  const [composing, setComposing] = React.useState(false);

  if (openPostId) {
    return (
      <PostView
        postId={openPostId}
        roomName={roomName}
        onBack={() => setOpenPostId(null)}
      />
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={`Forum: ${roomName}`}>
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-5">
        <LayoutList className="size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground sm:text-base">
            {roomName}
          </p>
          <p className="text-xs text-muted-foreground">Forum channel</p>
        </div>
        <button
          type="button"
          onClick={() => setComposing((v) => !v)}
          className="flex h-9 items-center gap-1.5 rounded-xl bg-primary/12 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/20"
        >
          <Plus className="size-4" aria-hidden />
          New post
        </button>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-2xl p-3 sm:p-4">
          {composing && (
            <NewPostForm roomId={roomId} onDone={() => setComposing(false)} />
          )}
          <PostList roomId={roomId} onOpen={setOpenPostId} />
        </div>
      </ScrollArea>
    </section>
  );
}

function PostList({
  roomId,
  onOpen,
}: {
  roomId: Id<"chatRooms">;
  onOpen: (id: Id<"forumPosts">) => void;
}) {
  const posts = useQuery(api.forums.listPosts, { roomId }) as
    | PostRow[]
    | undefined;

  if (posts === undefined) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/30" aria-hidden />
        ))}
      </div>
    );
  }
  if (posts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-16 text-center">
        <LayoutList className="size-7 text-muted-foreground/50" aria-hidden />
        <p className="text-sm text-muted-foreground">No posts yet.</p>
        <p className="text-xs text-muted-foreground/70">
          Start a discussion with “New post”.
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {posts.map((p) => (
        <li key={String(p.id)}>
          <button
            type="button"
            onClick={() => onOpen(p.id)}
            className="w-full rounded-xl border border-border/50 bg-muted/15 p-3 text-left transition-colors hover:bg-muted/25"
          >
            <div className="flex items-center gap-2">
              {p.pinned && (
                <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-primary">
                  Pinned
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                {p.title}
              </span>
            </div>
            {p.excerpt && (
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                {p.excerpt}
              </p>
            )}
            <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
              <Avatar name={p.author.name} />
              <span>{p.author.name}</span>
              <span aria-hidden>·</span>
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="size-3" aria-hidden />
                {p.replyCount}
              </span>
              <span aria-hidden>·</span>
              <span>{relTime(p.lastActivityAt)}</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NewPostForm({
  roomId,
  onDone,
}: {
  roomId: Id<"chatRooms">;
  onDone: () => void;
}) {
  const createPost = useMutation(api.forums.createPost);
  const [title, setTitle] = React.useState("");
  const [content, setContent] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const submit = async () => {
    if (!title.trim()) {
      toast.error("Give your post a title.");
      return;
    }
    setBusy(true);
    try {
      await createPost({ roomId, title, content });
      toast.success("Post created");
      onDone();
    } catch {
      toast.error("Couldn't create the post.");
    } finally {
      setBusy(false);
    }
  };

  const field =
    "glass-inset w-full rounded-lg border-0 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="mb-3 space-y-2 rounded-xl border border-border/50 bg-muted/15 p-3">
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={140}
        placeholder="Post title"
        className={field}
      />
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={3}
        maxLength={4000}
        placeholder="Write something…"
        className={cn(field, "resize-none")}
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          disabled={busy}
          className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-foreground hover:brightness-110 disabled:opacity-60"
        >
          {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          Post
        </button>
      </div>
    </div>
  );
}

function PostView({
  postId,
  roomName,
  onBack,
}: {
  postId: Id<"forumPosts">;
  roomName: string;
  onBack: () => void;
}) {
  const post = useQuery(api.forums.getPost, { postId });
  const addReply = useMutation(api.forums.addReply);
  const [draft, setDraft] = useChatDraft("forum", String(postId));
  const [sending, setSending] = React.useState(false);

  const submit = async () => {
    const content = draft.trim();
    if (!content) return;
    setSending(true);
    setDraft("");
    try {
      await addReply({ postId, content });
    } catch {
      toast.error("Couldn't reply.");
      setDraft(content);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Forum post">
      <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:px-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to posts"
          className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          {post?.title ?? roomName}
        </p>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-2xl p-3 sm:p-4">
          {post === undefined ? (
            <div className="h-24 animate-pulse rounded-xl bg-muted/30" aria-hidden />
          ) : post === null ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              This post is unavailable.
            </p>
          ) : (
            <>
              <div className="rounded-xl border border-border/50 bg-muted/15 p-3.5">
                <div className="mb-2 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Avatar name={post.author.name} />
                  <span className="font-medium text-foreground/90">
                    {post.author.name}
                  </span>
                  <span aria-hidden>·</span>
                  <span>{relTime(post.createdAt)}</span>
                </div>
                <h2 className="text-base font-semibold text-foreground">
                  {post.title}
                </h2>
                {post.content && (
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-foreground/85">
                    {post.content}
                  </p>
                )}
              </div>

              <p className="mb-1 mt-4 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                {post.replies.length} repl{post.replies.length === 1 ? "y" : "ies"}
              </p>
              <ul className="space-y-2">
                {post.replies.map((r) => (
                  <li
                    key={String(r.id)}
                    className="rounded-xl bg-muted/15 p-2.5"
                  >
                    <div className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <Avatar name={r.author.name} />
                      <span className="font-medium text-foreground/90">
                        {r.author.name}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{relTime(r.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-foreground/85">
                      {r.content}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </ScrollArea>

      <div className="shrink-0 border-t border-border/60 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex items-end gap-2"
        >
          <textarea
            value={draft}
            autoCapitalize="sentences"
            autoCorrect="on"
            enterKeyHint="send"
            spellCheck
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={1}
            placeholder="Reply…"
            className="glass-inset max-h-32 min-h-10 w-full resize-none rounded-xl border-0 px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            aria-label="Send reply"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary transition-colors hover:bg-primary/25 disabled:opacity-50"
          >
            <SendHorizonal className="size-4" aria-hidden />
          </button>
        </form>
      </div>
    </section>
  );
}

export default ForumPane;
