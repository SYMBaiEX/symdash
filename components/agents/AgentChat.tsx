"use client";

import { useEffect, useRef, useState } from "react";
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
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Send, Loader2, Bot, Zap } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ChatMessage = Doc<"chatMessages">;

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function AgentAvatar({
  agent,
  size = "sm",
}: {
  agent: Doc<"agents">;
  size?: "sm" | "md";
}) {
  const sprite = spriteForRole(agent.roleKey);
  const dim = size === "md" ? "h-10 w-10" : "h-7 w-7";
  const textSize = size === "md" ? "text-sm" : "text-xs";

  return (
    <div
      className={cn(
        dim,
        "rounded-2xl flex items-center justify-center shrink-0 font-bold ring-1",
        textSize,
      )}
      style={{
        background: `radial-gradient(circle at 35% 35%, ${sprite.body}55, ${sprite.body}22)`,
        border: `1.5px solid ${sprite.body}55`,
        color: sprite.accent,
      }}
    >
      <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
        {sprite.glyph}
      </span>
    </div>
  );
}

function MessageBubble({
  message,
  agent,
  index,
}: {
  message: ChatMessage;
  agent: Doc<"agents">;
  index: number;
}) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  const sprite = spriteForRole(agent.roleKey);

  if (isSystem) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: index * 0.03, duration: 0.2 }}
        className="flex justify-center my-3"
      >
        <span className="text-[11px] text-muted-foreground/60 italic px-3 py-1 rounded-full bg-muted/20 border border-border/25">
          {message.content}
        </span>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03, duration: 0.22 }}
      className={cn(
        "flex gap-2.5 items-end",
        isUser ? "flex-row-reverse" : "flex-row",
      )}
    >
      {/* Avatar — agent side only */}
      {!isUser && <AgentAvatar agent={agent} size="sm" />}

      <div
        className={cn(
          "max-w-[75%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
          isUser
            ? "rounded-br-md bg-primary/15 border border-primary/30 text-foreground"
            : "rounded-bl-md glass-inset border text-foreground",
        )}
        style={
          !isUser
            ? { borderColor: `${sprite.body}30` }
            : undefined
        }
      >
        <p className="whitespace-pre-wrap break-words">{message.content}</p>
        <p
          className={cn(
            "text-[10px] mt-1.5 select-none tabular-nums",
            isUser
              ? "text-primary/50 text-right"
              : "text-muted-foreground/50",
          )}
        >
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      </div>

      {/* Balance spacer on user side */}
      {isUser && <div className="w-7 shrink-0" />}
    </motion.div>
  );
}

function TypingIndicator({ agent }: { agent: Doc<"agents"> }) {
  const sprite = spriteForRole(agent.roleKey);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.2 }}
      className="flex gap-2.5 items-end"
    >
      <AgentAvatar agent={agent} size="sm" />
      <div
        className="glass-inset rounded-2xl rounded-bl-md border px-4 py-3 flex gap-1.5 items-center"
        style={{ borderColor: `${sprite.body}30` }}
      >
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-primary/50"
            animate={{ y: [0, -5, 0] }}
            transition={{
              duration: 0.72,
              repeat: Infinity,
              delay: i * 0.16,
              ease: "easeInOut",
            }}
          />
        ))}
      </div>
    </motion.div>
  );
}

function EmptyState({ agent }: { agent: Doc<"agents"> }) {
  const sprite = spriteForRole(agent.roleKey);
  const prompts = [
    "What are you working on right now?",
    "Give me a status update on your tasks.",
    "Any blockers I should know about?",
    "What's your read on the current situation?",
  ];

  return (
    <div className="flex flex-col items-center justify-center h-full gap-5 px-6 py-8 text-center">
      {/* Large avatar ring */}
      <div
        className="w-18 h-18 rounded-3xl flex items-center justify-center text-3xl ring-2 shadow-lg"
        style={{
          background: `radial-gradient(circle at 35% 35%, ${sprite.body}55, ${sprite.body}22)`,
          border: `2px solid ${sprite.body}55`,
          color: sprite.accent,
          width: 72,
          height: 72,
          boxShadow: `0 0 24px ${sprite.body}30`,
        }}
      >
        <span style={{ textShadow: `0 0 14px ${sprite.accent}` }}>
          {sprite.glyph}
        </span>
      </div>
      <div className="space-y-1.5">
        <p className="font-heading text-base font-bold tracking-tight text-foreground">
          Open channel with {agent.name}
        </p>
        <p className="text-sm text-muted-foreground max-w-[240px] leading-relaxed">
          Brief this agent, request updates, or issue direct orders.
        </p>
      </div>
      <div className="w-full space-y-2">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground/60 font-semibold">
          Suggested
        </p>
        <div className="flex flex-col gap-1.5">
          {prompts.map((p) => (
            <button
              key={p}
              className="text-left text-xs px-3 py-2.5 rounded-xl glass-inset border border-border/40 text-muted-foreground hover:border-primary/40 hover:text-foreground hover:bg-primary/5 transition-colors"
              onClick={() => { /* handled by parent */ }}
              aria-label={`Suggested prompt: ${p}`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function AgentChat() {
  const { chatAgentId, closeChat } = useUIStore();
  const open = chatAgentId !== null;

  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const agentId = chatAgentId as Id<"agents"> | null;

  const agent = useQuery(api.agents.get, agentId ? { agentId } : "skip");
  const messages = useQuery(
    api.chat.listForAgent,
    agentId ? { agentId, limit: 100 } : "skip",
  );
  const sendMessage = useMutation(api.chat.send);

  const sprite = agent ? spriteForRole(agent.roleKey) : null;

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (!scrollRef.current) return;
    const el = scrollRef.current.querySelector("[data-radix-scroll-area-viewport]");
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, isTyping]);

  // Focus input when sheet opens
  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Clear typing hint when agent replies
  useEffect(() => {
    if (!messages) return;
    const last = messages[messages.length - 1];
    if (last?.role === "agent") {
      setIsTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    }
  }, [messages]);

  async function handleSend() {
    const content = input.trim();
    if (!content || !agentId) return;
    setInput("");
    setIsTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => setIsTyping(false), 30_000);
    try {
      await sendMessage({ agentId, content });
    } catch {
      setIsTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <Sheet open={open} onOpenChange={(v) => !v && closeChat()}>
      <SheetContent
        side="right"
        className="w-[420px] max-w-full p-0 flex flex-col gap-0 bg-background/80 backdrop-blur-xl border-l border-border/40"
        aria-label="Agent chat"
      >
        {/* ── Header — glass-panel chrome ── */}
        <SheetHeader className="shrink-0 px-5 py-3.5 border-b border-border/30 glass-panel rounded-none">
          <div className="flex items-center gap-3">
            {agent ? (
              <AgentAvatar agent={agent} size="md" />
            ) : (
              <div className="h-10 w-10 rounded-2xl bg-muted/50 animate-pulse" />
            )}
            <div className="flex-1 min-w-0">
              <SheetTitle className="font-heading text-sm font-bold truncate leading-tight">
                {agent?.name ?? <span className="opacity-40">Loading…</span>}
              </SheetTitle>
              {agent && sprite && (
                <div className="flex items-center gap-2 mt-0.5">
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 uppercase tracking-widest h-4 font-semibold rounded-full"
                    style={{
                      borderColor: `${sprite.body}55`,
                      color: sprite.body,
                      backgroundColor: `${sprite.body}14`,
                    }}
                  >
                    {agent.role}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground/60 flex items-center gap-1">
                    <Zap className="w-2.5 h-2.5 text-primary/60" />
                    Lv {agent.level}
                  </span>
                </div>
              )}
            </div>
            <div className="rounded-xl bg-muted/40 ring-1 ring-border/30 p-1.5">
              <Bot className="w-3.5 h-3.5 text-muted-foreground/50" />
            </div>
          </div>
        </SheetHeader>

        {/* ── Messages ── */}
        <ScrollArea ref={scrollRef} className="flex-1 min-h-0">
          <div className="px-4 py-4">
            {messages === undefined ? (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className={cn("flex gap-2.5", i % 2 === 0 ? "flex-row-reverse" : "flex-row")}>
                    <div className="w-7 h-7 rounded-2xl bg-muted/50 animate-pulse shrink-0" />
                    <div
                      className="h-10 rounded-2xl bg-muted/40 animate-pulse"
                      style={{ width: `${45 + i * 15}%` }}
                    />
                  </div>
                ))}
              </div>
            ) : messages.length === 0 && agent ? (
              <EmptyState agent={agent} />
            ) : (
              <div className="space-y-3">
                {messages.map((msg, i) =>
                  agent ? (
                    <MessageBubble
                      key={msg._id}
                      message={msg}
                      agent={agent}
                      index={i}
                    />
                  ) : null,
                )}
                <AnimatePresence>
                  {isTyping && agent && <TypingIndicator agent={agent} />}
                </AnimatePresence>
              </div>
            )}
          </div>
        </ScrollArea>

        {/* ── Composer — glass-inset bar ── */}
        <div className="shrink-0 px-4 py-3.5 border-t border-border/30 bg-card/30 backdrop-blur-sm">
          <div className="flex items-end gap-2">
            <div className="flex-1 glass-inset rounded-2xl overflow-hidden border border-border/40 focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/30 transition-all">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={agent ? `Message ${agent.name}…` : "Loading agent…"}
                disabled={!agent}
                rows={1}
                aria-label="Message input"
                className={cn(
                  "w-full resize-none bg-transparent px-4 py-2.5",
                  "text-sm placeholder:text-muted-foreground/40 text-foreground",
                  "focus:outline-none",
                  "disabled:opacity-40 disabled:cursor-not-allowed",
                  "min-h-[42px] max-h-[120px] leading-relaxed",
                )}
                style={{ fieldSizing: "content" } as React.CSSProperties}
              />
            </div>
            <Button
              size="icon"
              onClick={handleSend}
              disabled={!input.trim() || !agent || isTyping}
              aria-label="Send message"
              className="h-[42px] w-[42px] rounded-2xl shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 ring-glow"
            >
              {isTyping ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground/35 mt-1.5 text-center select-none tracking-wide">
            Enter to send · Shift+Enter for newline
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
