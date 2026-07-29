"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id, Doc } from "@/convex/_generated/dataModel";
import { useUIStore } from "@/lib/store";
import { spriteForRole } from "@/lib/sprites";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StatusBadge, type StatusKind } from "@/components/ui/status-badge";
import { ErrorState, SkeletonRow } from "@/components/common/states";
import { useIsMobile } from "@/hooks/use-media-query";
import { useLiveFlash } from "@/hooks/use-live-flash";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";
import { Send, Loader2, Zap, Wrench, MessageSquarePlus } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  fadeRise,
  listContainer,
  listItem,
  SPRING_SETTLE,
  TAP,
} from "@/lib/motion";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ChatMessage = Doc<"chatMessages">;
type Agent = Doc<"agents">;

/** Map the live agent `currentState` onto the canonical StatusBadge set (§2.5). */
const STATE_TO_STATUS: Record<Agent["currentState"], StatusKind> = {
  idle: "idle",
  queued: "queued",
  routing: "working",
  working: "working",
  collaborating: "working",
  waiting_approval: "pending",
  blocked: "blocked",
  resting: "paused",
  completed: "completed",
  failed: "failed",
  paused: "paused",
};

/** Normalize the loosely-typed `toolCalls` blob into chip-friendly rows. */
type ToolCallChip = { name: string; status?: string };
function readToolCalls(raw: unknown): ToolCallChip[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((tc): ToolCallChip | null => {
      if (!tc || typeof tc !== "object") return null;
      const o = tc as Record<string, unknown>;
      const name =
        (typeof o.toolName === "string" && o.toolName) ||
        (typeof o.name === "string" && o.name) ||
        (typeof o.tool === "string" && o.tool) ||
        null;
      if (!name) return null;
      const status = typeof o.status === "string" ? o.status : undefined;
      return { name, status };
    })
    .filter((x): x is ToolCallChip => x !== null);
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/**
 * Procedural agent sprite badge. The crew IS the color in the grayscale world,
 * so the sprite hex is intentional content (data-viz-adjacent), not chrome.
 */
function AgentAvatar({
  agent,
  size = "sm",
}: {
  agent: Agent;
  size?: "sm" | "md" | "lg";
}) {
  const sprite = spriteForRole(agent.roleKey);
  const dim =
    size === "lg" ? "size-16 text-3xl" : size === "md" ? "size-10 text-sm" : "size-7 text-xs";
  return (
    <div
      aria-hidden
      className={cn(
        dim,
        "flex shrink-0 items-center justify-center rounded-2xl font-bold ring-1 ring-white/[0.06]",
      )}
      style={{
        background: `radial-gradient(circle at 35% 35%, ${sprite.body}55, ${sprite.body}1f)`,
        border: `1.5px solid ${sprite.body}55`,
        color: sprite.accent,
      }}
    >
      <span style={{ textShadow: `0 0 10px ${sprite.accent}` }}>{sprite.glyph}</span>
    </div>
  );
}

/** Tool-call chips rendered under an agent bubble (§7 badges/chips). */
function ToolCallChips({ calls }: { calls: ToolCallChip[] }) {
  if (calls.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Tools used">
      {calls.map((tc, i) => {
        const errored = tc.status === "error" || tc.status === "failed";
        return (
          <li
            key={`${tc.name}-${i}`}
            className={cn(
              "inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5",
              "font-mono text-[10px] tracking-tight tabular-nums",
              errored
                ? "border-destructive/30 bg-destructive/12 text-destructive"
                : "border-primary/25 bg-primary/10 text-primary",
            )}
          >
            <Wrench aria-hidden className="size-2.5" />
            <span className="max-w-[160px] truncate">{tc.name}</span>
          </li>
        );
      })}
    </ul>
  );
}

function MessageBubble({
  message,
  agent,
}: {
  message: ChatMessage;
  agent: Agent;
}) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  const sprite = spriteForRole(agent.roleKey);
  const toolCalls = useMemo(() => readToolCalls(message.toolCalls), [message.toolCalls]);

  if (isSystem) {
    return (
      <motion.div
        variants={listItem}
        className="my-1 flex justify-center"
        role="listitem"
      >
        <span className="rounded-full border border-white/[0.06] bg-muted/40 px-3 py-1 text-[11px] italic text-muted-foreground">
          {message.content}
        </span>
      </motion.div>
    );
  }

  return (
    <motion.div
      variants={listItem}
      role="listitem"
      className={cn(
        "flex items-end gap-2.5",
        isUser ? "flex-row-reverse" : "flex-row",
      )}
    >
      {/* Avatar — agent side only; user side gets a balance spacer */}
      {!isUser ? <AgentAvatar agent={agent} size="sm" /> : <div className="w-7 shrink-0" />}

      <div className="max-w-[78%] @sm/chat:max-w-[72%]">
        {/* Bubbles are SOLID surfaces (§3: rows/bubbles never glass) */}
        <div
          className={cn(
            "rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
            isUser
              ? "rounded-br-md border border-primary/25 bg-primary/15 text-foreground"
              : "rounded-bl-md border bg-card text-foreground",
          )}
          style={!isUser ? { borderColor: `${sprite.body}33` } : undefined}
        >
          <p className="break-words whitespace-pre-wrap">{message.content}</p>
          {!isUser && <ToolCallChips calls={toolCalls} />}
        </div>
        <p
          className={cn(
            "mt-1 select-none px-1 font-mono text-[10px] tabular-nums text-muted-foreground/55",
            isUser ? "text-right" : "text-left",
          )}
        >
          {formatTime(message.createdAt)}
        </p>
      </div>
    </motion.div>
  );
}

/** Animated "agent is composing" indicator (§4.4 dot bounce). */
function TypingIndicator({ agent }: { agent: Agent }) {
  const sprite = spriteForRole(agent.roleKey);
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
      transition={SPRING_SETTLE}
      className="flex items-end gap-2.5"
      role="status"
      aria-label={`${agent.name} is composing a reply`}
    >
      <AgentAvatar agent={agent} size="sm" />
      <div
        className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border bg-card px-4 py-3"
        style={{ borderColor: `${sprite.body}33` }}
      >
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            aria-hidden
            className="size-1.5 rounded-full bg-primary/60"
            animate={reduceMotion ? {} : { y: [0, -5, 0] }}
            transition={
              reduceMotion
                ? {}
                : {
                    duration: 0.72,
                    repeat: Infinity,
                    delay: i * 0.16,
                    ease: "easeInOut",
                  }
            }
          />
        ))}
      </div>
    </motion.div>
  );
}

const SUGGESTED_PROMPTS = [
  "What are you working on right now?",
  "Give me a status update on your tasks.",
  "Any blockers I should know about?",
  "What's your read on the current situation?",
];

/** On-theme empty conversation surface with one-tap suggested prompts (§8). */
function ChatEmptyState({
  agent,
  onPick,
}: {
  agent: Agent;
  onPick: (prompt: string) => void;
}) {
  return (
    <motion.div
      variants={fadeRise}
      initial="initial"
      animate="animate"
      className="flex h-full flex-col items-center justify-center gap-5 px-6 py-10 text-center"
    >
      <AgentAvatar agent={agent} size="lg" />
      <div className="space-y-1.5">
        <h3 className="font-heading text-base font-bold tracking-[-0.01em] text-foreground">
          Start a conversation
        </h3>
        <p className="mx-auto max-w-[240px] text-sm leading-relaxed text-muted-foreground">
          Brief {agent.name}, request updates, or issue direct orders.
        </p>
      </div>
      <div className="w-full space-y-2">
        <p className="hud-meta text-left text-muted-foreground/70">Suggested</p>
        <ul className="flex flex-col gap-1.5">
          {SUGGESTED_PROMPTS.map((p) => (
            <li key={p}>
              <motion.button
                type="button"
                whileTap={TAP}
                onClick={() => onPick(p)}
                aria-label={`Send suggested message: ${p}`}
                className={cn(
                  "glass-inset tactile flex min-h-[44px] w-full items-center rounded-xl border border-white/[0.06] px-3.5 py-2.5",
                  "text-left text-xs text-muted-foreground transition-colors",
                  "hover:border-primary/40 hover:bg-primary/[0.06] hover:text-foreground",
                )}
              >
                {p}
              </motion.button>
            </li>
          ))}
        </ul>
      </div>
    </motion.div>
  );
}

/** Skeleton conversation that preserves the bubble layout (no shift, §8). */
function ChatLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="space-y-5 px-1"
    >
      <span className="sr-only">Loading conversation…</span>
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className={cn("flex", i % 2 === 0 ? "justify-start" : "justify-end")}
        >
          <SkeletonRow className="w-3/5" />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function AgentChat() {
  const { chatAgentId, closeChat } = useUIStore();
  const open = chatAgentId !== null;
  const isMobile = useIsMobile();

  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sendError, setSendError] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const agentId = chatAgentId as Id<"agents"> | null;

  const agent = useQuery(api.agents.get, agentId ? { agentId } : "skip");
  const messages = useQuery(
    api.chat.listForAgent,
    agentId ? { agentId, limit: 100 } : "skip",
  );
  const sendMessage = useMutation(api.chat.send);

  const agentLoading = agentId !== null && agent === undefined;
  const messagesLoading = agentId !== null && messages === undefined;

  // Flash the transcript when a new message arrives (§4.4 live-data flash).
  const flash = useLiveFlash(messages?.length ?? 0);

  // Auto-scroll to bottom on new messages / typing (transform-free; native scroll).
  useEffect(() => {
    const el = viewportRef.current?.querySelector<HTMLElement>(
      "[data-radix-scroll-area-viewport]",
    );
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, isTyping]);

  // Focus the composer shortly after the sheet opens.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 140);
    return () => clearTimeout(t);
  }, [open]);

  // Reset transient UI when the target agent changes / sheet closes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset transient compose UI when the target agent changes
    setInput("");
    setIsTyping(false);
    setSendError(false);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
  }, [chatAgentId]);

  // Clear the typing hint + announce when the agent replies.
  useEffect(() => {
    if (!messages || messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (last.role === "agent") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the typing hint when a new agent reply arrives from the live query
      setIsTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      announce(`${agent?.name ?? "Agent"} replied.`);
    }
  }, [messages, agent?.name]);

  // Clean up the typing timer on unmount.
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  async function submit(content: string) {
    const text = content.trim();
    if (!text || !agentId) return;
    setInput("");
    setSendError(false);
    setIsTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => setIsTyping(false), 30_000);
    try {
      await sendMessage({ agentId, content: text });
    } catch {
      setIsTyping(false);
      setSendError(true);
      setInput(text); // restore so the operator can retry
      announce("Message failed to send.", "assertive");
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submit(input);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit(input);
    }
  }

  const canSend = Boolean(input.trim()) && Boolean(agent) && !isTyping;
  const status: StatusKind | null = agent
    ? STATE_TO_STATUS[agent.currentState] ?? "idle"
    : null;

  return (
    <Sheet open={open} onOpenChange={(v) => !v && closeChat()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        showCloseButton={false}
        aria-label={agent ? `Chat with ${agent.name}` : "Agent chat"}
        className={cn(
          "@container/chat flex flex-col gap-0 p-0",
          isMobile
            ? "h-[88dvh] max-h-[88dvh] w-full max-w-full rounded-t-3xl"
            : "h-full w-[420px] max-w-full sm:max-w-[420px]",
        )}
      >
        {/* ── Header — brushed chrome, agent identity ── */}
        <SheetHeader className="hud-sheen relative shrink-0 gap-0 border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-3">
            {agentLoading ? (
              <div className="size-10 shrink-0 animate-pulse rounded-2xl bg-muted/60" />
            ) : agent ? (
              <AgentAvatar agent={agent} size="md" />
            ) : null}

            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate font-heading text-sm font-bold leading-tight">
                {agent?.name ?? (
                  <span className="text-muted-foreground/50">Loading agent…</span>
                )}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Direct comms channel. Send messages, request updates, and issue
                orders to this agent.
              </SheetDescription>
              {agent && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="hud-meta text-muted-foreground/80">
                    {agent.role}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-muted-foreground/70">
                    <Zap aria-hidden className="size-2.5 text-primary/70" />
                    Lv {agent.level}
                  </span>
                </div>
              )}
            </div>

            {status && (
              <StatusBadge status={status} size="sm" className="shrink-0" />
            )}
          </div>
        </SheetHeader>

        {/* ── Messages ── */}
        <ScrollArea ref={viewportRef} className={cn("min-h-0 flex-1", flash.className)}>
          <div className="px-4 py-4">
            <AnimatePresence mode="wait" initial={false}>
              {messagesLoading ? (
                <motion.div
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                >
                  <ChatLoadingSkeleton />
                </motion.div>
              ) : messages && messages.length === 0 && agent ? (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  className="h-full"
                >
                  <ChatEmptyState agent={agent} onPick={(p) => void submit(p)} />
                </motion.div>
              ) : messages && agent ? (
                <motion.ul
                  key="thread"
                  variants={listContainer}
                  initial="initial"
                  animate="animate"
                  className="flex flex-col gap-3"
                  role="log"
                  aria-label="Conversation"
                  aria-live="polite"
                  aria-relevant="additions"
                >
                  {messages.map((msg) => (
                    <MessageBubble key={msg._id} message={msg} agent={agent} />
                  ))}
                  <AnimatePresence>
                    {isTyping && <TypingIndicator agent={agent} />}
                  </AnimatePresence>
                </motion.ul>
              ) : null}
            </AnimatePresence>
          </div>
        </ScrollArea>

        {/* ── Send-error banner (recoverable, §8) ── */}
        <AnimatePresence>
          {sendError && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.12 } }}
              className="shrink-0 overflow-hidden px-4"
            >
              <ErrorState
                id="agent-chat-error"
                title="Message failed to send"
                description="Your message wasn’t delivered. Check the channel and try again."
                onRetry={() => void submit(input)}
                retryLabel="Resend"
                className="my-3 px-4 py-5"
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Composer — recessed glass-inset bar, 44px controls ── */}
        <div className="shrink-0 border-t border-white/[0.06] bg-card px-4 py-3.5">
          <div className="flex items-end gap-2">
            <div
              className={cn(
                "glass-inset flex-1 overflow-hidden rounded-2xl border transition-colors",
                sendError
                  ? "border-destructive/40 focus-within:border-destructive/60 focus-within:ring-1 focus-within:ring-destructive/30"
                  : "border-white/[0.06] focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/30",
              )}
            >
              <label htmlFor="agent-chat-input" className="sr-only">
                Message {agent?.name ?? "agent"}
              </label>
              <textarea
                id="agent-chat-input"
                ref={inputRef}
                value={input}
                autoCapitalize="sentences"
                autoCorrect="on"
                enterKeyHint="send"
                spellCheck
                onChange={(e) => {
                  setInput(e.target.value);
                  if (sendError) setSendError(false);
                }}
                onKeyDown={handleKeyDown}
                placeholder={agent ? `Message ${agent.name}…` : "Loading agent…"}
                disabled={!agent}
                rows={1}
                aria-invalid={sendError || undefined}
                aria-describedby={sendError ? "agent-chat-error" : undefined}
                className={cn(
                  "min-h-[44px] max-h-[140px] w-full resize-none bg-transparent px-4 py-3 leading-relaxed",
                  "text-sm text-foreground placeholder:text-muted-foreground/45",
                  "focus:outline-none disabled:cursor-not-allowed disabled:opacity-40",
                )}
                style={{ fieldSizing: "content" } as React.CSSProperties}
              />
            </div>
            <motion.div whileTap={canSend ? TAP : undefined}>
              <Button
                size="icon"
                onClick={() => void submit(input)}
                disabled={!canSend}
                aria-label={isTyping ? "Awaiting reply" : "Send message"}
                className="ring-glow size-11 shrink-0 rounded-2xl"
              >
                {isTyping ? (
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                ) : (
                  <Send aria-hidden className="size-4" />
                )}
              </Button>
            </motion.div>
          </div>
          <p className="mt-1.5 flex items-center justify-center gap-1.5 text-center text-[10px] tracking-wide text-muted-foreground/45">
            <MessageSquarePlus aria-hidden className="size-2.5" />
            <span>Enter to send · Shift+Enter for newline · ⌘↵ also sends</span>
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
