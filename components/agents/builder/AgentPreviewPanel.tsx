"use client";

/**
 * AgentPreviewPanel — the builder's sandboxed "Test" surface.
 *
 * The operator types a message and the DRAFT agent (current unsaved config:
 * model + systemPrompt + personality + name) replies via the public
 * `api.agentBuilder.previewAgent` action. No tools, no DB writes, no real cost
 * ledgering — it is clearly labelled a sandbox preview so it never reads as the
 * live agent. Mirrors AgentChat's bubble layout + suggested-prompt pattern.
 *
 * Owned by the Agent Builder. Self-contained: takes the draft fields it needs.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import * as Lucide from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";

import { spriteForRole } from "@/lib/sprites";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/announce";
import { listContainer, listItem, SPRING_SETTLE, TAP } from "@/lib/motion";
import type { AgentAIProvider } from "@/lib/ai-models";

import { Button } from "@/components/ui/button";
import { HudMeta } from "@/components/ui/hud-panel";

type PreviewRole = "user" | "agent";

interface PreviewTurn {
  id: string;
  role: PreviewRole;
  content: string;
  costCents?: number;
  tokensIn?: number;
  tokensOut?: number;
  failed?: boolean;
}

/** Draft identity surfaced to the preview action (no save required). */
export interface PreviewDraft {
  companyId: Id<"companies">;
  name: string;
  role: string;
  roleKey: string;
  aiProvider: AgentAIProvider;
  model: string;
  systemPrompt: string;
  personality: string;
  accentColor: string;
}

const SAMPLE_PROMPTS = [
  "Introduce yourself in one line.",
  "What would you tackle first for us?",
  "How do you decide when to ask me before acting?",
];

/** Avatar tile mirroring the builder's glyph badge (accent-tinted). */
function PreviewAvatar({ draft, size = 28 }: { draft: PreviewDraft; size?: number }) {
  const sprite = spriteForRole(draft.roleKey);
  const glow = draft.accentColor || sprite.body;
  const initial = draft.name.trim().charAt(0).toUpperCase();
  return (
    <div
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-2xl font-bold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `radial-gradient(circle at 35% 30%, ${glow}55, ${glow}1f)`,
        border: `1.5px solid ${glow}55`,
        color: sprite.accent,
      }}
    >
      <span style={{ textShadow: `0 0 8px ${sprite.accent}` }}>
        {initial || sprite.glyph}
      </span>
    </div>
  );
}

/** A single preview bubble (operator right / agent left), with a usage footer. */
function PreviewBubble({ turn, draft }: { turn: PreviewTurn; draft: PreviewDraft }) {
  const isUser = turn.role === "user";
  const sprite = spriteForRole(draft.roleKey);
  return (
    <motion.li
      variants={listItem}
      className={cn("flex items-end gap-2.5", isUser ? "flex-row-reverse" : "flex-row")}
    >
      {!isUser ? <PreviewAvatar draft={draft} size={28} /> : <span className="w-7 shrink-0" />}
      <div className="max-w-[80%]">
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
            isUser
              ? "rounded-br-md border border-primary/25 bg-primary/15 text-foreground"
              : turn.failed
                ? "rounded-bl-md border border-destructive/30 bg-destructive/[0.08] text-foreground"
                : "rounded-bl-md border bg-card text-foreground",
          )}
          style={!isUser && !turn.failed ? { borderColor: `${sprite.body}33` } : undefined}
        >
          <p className="break-words whitespace-pre-wrap">{turn.content}</p>
        </div>
        {!isUser && !turn.failed && (turn.costCents || turn.tokensIn || turn.tokensOut) ? (
          <p className="mt-1 flex items-center gap-2 px-1 font-mono text-[10px] tabular-nums text-muted-foreground/55">
            <span className="inline-flex items-center gap-1">
              <Lucide.Coins aria-hidden className="size-2.5" />
              {turn.costCents ? `${turn.costCents}¢` : "<1¢"}
            </span>
            {turn.tokensIn || turn.tokensOut ? (
              <span>
                {turn.tokensIn ?? 0}→{turn.tokensOut ?? 0} tok
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
    </motion.li>
  );
}

/** Animated composing indicator (dot bounce), matching AgentChat. */
function PreviewTyping({ draft }: { draft: PreviewDraft }) {
  const sprite = spriteForRole(draft.roleKey);
  const reducedMotion = useReducedMotion();
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
      transition={SPRING_SETTLE}
      className="flex items-end gap-2.5"
      role="status"
      aria-label={`${draft.name || "Agent"} is composing a reply`}
    >
      <PreviewAvatar draft={draft} size={28} />
      <div
        className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border bg-card px-3.5 py-2.5"
        style={{ borderColor: `${sprite.body}33` }}
      >
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            aria-hidden
            className="size-1.5 rounded-full bg-primary/60"
            animate={reducedMotion ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 0.72, repeat: Infinity, delay: i * 0.16, ease: "easeInOut" }}
          />
        ))}
      </div>
    </motion.li>
  );
}

export function AgentPreviewPanel({ draft }: { draft: PreviewDraft }) {
  const preview = useAction(api.agentBuilder.previewAgent);

  const [turns, setTurns] = useState<PreviewTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);

  const promptMissing = !draft.systemPrompt.trim();

  // Auto-scroll the transcript on new turns / typing.
  useEffect(() => {
    const el = viewportRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || busy || promptMissing) return;
      setInput("");
      const userTurn: PreviewTurn = {
        id: `u${seq.current++}`,
        role: "user",
        content: text,
      };
      setTurns((t) => [...t, userTurn]);
      setBusy(true);
      try {
        const res = await preview({
          companyId: draft.companyId,
          message: text,
          name: draft.name,
          role: draft.role || undefined,
          aiProvider: draft.aiProvider,
          model: draft.model || undefined,
          systemPrompt: draft.systemPrompt,
          personality: draft.personality || undefined,
        });
        setTurns((t) => [
          ...t,
          {
            id: `a${seq.current++}`,
            role: "agent",
            content: res.text,
            costCents: res.costCents,
            tokensIn: res.tokensIn,
            tokensOut: res.tokensOut,
            failed: res.failed,
          },
        ]);
        announce(`${draft.name || "Agent"} replied in preview.`);
      } catch {
        setTurns((t) => [
          ...t,
          {
            id: `a${seq.current++}`,
            role: "agent",
            content:
              "The preview couldn't reach the model. Check your connection and try again.",
            failed: true,
          },
        ]);
        announce("Preview failed.", "assertive");
      } finally {
        setBusy(false);
      }
    },
    [busy, promptMissing, preview, draft],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  const canSend = Boolean(input.trim()) && !busy && !promptMissing;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Sandbox banner — make it unmistakable this isn't the live agent. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 bg-amber-400/[0.06] px-4 py-2">
        <Lucide.FlaskConical aria-hidden className="size-3.5 shrink-0 text-amber-400" />
        <p className="text-[11px] leading-snug text-muted-foreground">
          <span className="font-semibold text-amber-400">Sandbox preview.</span>{" "}
          Replies use your unsaved draft (model, prompt, personality). No tools, no
          spending, nothing saved.
        </p>
      </div>

      {/* Transcript */}
      <div ref={viewportRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {promptMissing ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 ring-1 ring-primary/20">
              <Lucide.MessageSquareDashed aria-hidden className="size-5 text-primary/70" />
            </span>
            <p className="max-w-[260px] text-sm text-muted-foreground">
              Add system instructions in the{" "}
              <span className="font-medium text-foreground">Brain</span> section to
              start testing this agent.
            </p>
          </div>
        ) : turns.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 px-2 text-center">
            <PreviewAvatar draft={draft} size={56} />
            <div className="space-y-1.5">
              <h3 className="font-heading text-base font-bold tracking-[-0.01em] text-foreground">
                Test {draft.name.trim() || "your agent"}
              </h3>
              <p className="mx-auto max-w-[260px] text-sm leading-relaxed text-muted-foreground">
                Send a message to see how this draft responds before you save it.
              </p>
            </div>
            <div className="w-full space-y-2">
              <HudMeta className="text-left text-muted-foreground/70">Try</HudMeta>
              <ul className="flex flex-col gap-1.5">
                {SAMPLE_PROMPTS.map((p) => (
                  <li key={p}>
                    <motion.button
                      type="button"
                      whileTap={TAP}
                      onClick={() => void send(p)}
                      aria-label={`Send sample message: ${p}`}
                      className={cn(
                        "glass-inset tactile flex min-h-[44px] w-full items-center rounded-xl border border-white/[0.06] px-3.5 py-2.5",
                        "text-left text-xs text-muted-foreground transition-colors",
                        "hover:border-primary/40 hover:bg-primary/[0.06] hover:text-foreground",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                    >
                      {p}
                    </motion.button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <motion.ul
            variants={listContainer}
            initial="initial"
            animate="animate"
            className="flex flex-col gap-3"
            role="log"
            aria-label="Preview conversation"
            aria-live="polite"
            aria-relevant="additions"
          >
            {turns.map((t) => (
              <PreviewBubble key={t.id} turn={t} draft={draft} />
            ))}
            <AnimatePresence>
              {busy ? <PreviewTyping draft={draft} /> : null}
            </AnimatePresence>
          </motion.ul>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-white/[0.06] bg-card px-4 py-3">
        <div className="flex items-end gap-2">
          <div
            className={cn(
              "glass-inset flex-1 overflow-hidden rounded-2xl border border-white/[0.06] transition-colors",
              "focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/30",
            )}
          >
            <label htmlFor="ab-preview-input" className="sr-only">
              Test message to {draft.name.trim() || "the agent"}
            </label>
            <textarea
              id="ab-preview-input"
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={
                promptMissing
                  ? "Add system instructions first…"
                  : `Message ${draft.name.trim() || "this draft"}…`
              }
              disabled={promptMissing}
              rows={1}
              className={cn(
                "min-h-[44px] max-h-[120px] w-full resize-none bg-transparent px-4 py-3 leading-relaxed",
                "text-sm text-foreground placeholder:text-muted-foreground/45",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
              )}
              style={{ fieldSizing: "content" } as React.CSSProperties}
            />
          </div>
          <motion.div whileTap={canSend ? TAP : undefined}>
            <Button
              size="icon"
              onClick={() => void send(input)}
              disabled={!canSend}
              aria-label={busy ? "Awaiting reply" : "Send test message"}
              className="ring-glow size-11 shrink-0 rounded-2xl"
            >
              {busy ? (
                <Lucide.Loader2 aria-hidden className="size-4 animate-spin" />
              ) : (
                <Lucide.Send aria-hidden className="size-4" />
              )}
            </Button>
          </motion.div>
        </div>
        <p className="mt-1.5 text-center text-[10px] tracking-wide text-muted-foreground/45">
          Enter to send · Shift + Enter for newline
        </p>
      </div>
    </div>
  );
}
