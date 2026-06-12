"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Send, MailOpen, RotateCcw, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// ---------------------------------------------------------------------------
// ContactForm — a minimal, self-contained contact form. There is NO backend
// (no Convex function): submit composes the fields into a mailto: link and
// hands off to the user's mail client. Because that handoff can silently fail
// (no mail client configured, mailto blocked), the post-submit state never
// claims the message was SENT — it explains the handoff and shows the address
// itself, copyable, so the message is never lost. Honors the Starlight
// glass-inset field idioms.
// ---------------------------------------------------------------------------

const CONTACT_EMAIL = "hello@spacecase.app";

export function ContactForm() {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [handedOff, setHandedOff] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const prefersReducedMotion = useReducedMotion();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // No backend wired here — we open the user's mail client with the message
    // pre-filled. We deliberately do NOT claim the message was sent: if no mail
    // client picks up the mailto, nothing went anywhere.
    const subject = encodeURIComponent(
      name ? `Space Case — message from ${name}` : "Space Case — hello",
    );
    const body = encodeURIComponent(
      `${message}\n\n— ${name || "A space cowboy"}${email ? ` (${email})` : ""}`,
    );
    if (typeof window !== "undefined") {
      window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    }
    setHandedOff(true);
  }

  function reset() {
    setHandedOff(false);
    setCopied(false);
    setName("");
    setEmail("");
    setMessage("");
  }

  function copyAddress() {
    void navigator.clipboard
      .writeText(CONTACT_EMAIL)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        // Clipboard unavailable — the address is still visible + selectable.
      });
  }

  if (handedOff) {
    return (
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
        animate={prefersReducedMotion ? false : { opacity: 1, scale: 1 }}
        transition={{ duration: 0.35 }}
        role="status"
        aria-live="polite"
        className="glass-panel specular relative isolate flex flex-col items-center overflow-hidden rounded-2xl px-6 py-9 text-center"
      >
        <span className="relative z-10 mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30 ring-glow">
          <MailOpen className="size-6 text-primary" aria-hidden />
        </span>
        <h2 className="relative z-10 mb-1.5 font-heading text-lg font-semibold text-glow">
          Over to your email app.
        </h2>
        <p className="relative z-10 mb-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
          Your email app should have opened with the message pre-filled — hit
          send there to reach us. If nothing opened, write to us directly:
        </p>

        {/* The address itself, shown + copyable, so the message is never lost. */}
        <div className="glass-inset relative z-10 mb-6 flex items-center gap-2 rounded-xl py-1.5 pl-3.5 pr-1.5">
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="font-mono text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {CONTACT_EMAIL}
          </a>
          <button
            type="button"
            onClick={copyAddress}
            disabled={copied}
            aria-label={copied ? "Address copied" : "Copy email address"}
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {copied ? (
              <Check className="size-4 text-primary" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={reset}
          className="relative z-10 gap-2 rounded-xl font-semibold tactile"
        >
          <RotateCcw className="size-4" />
          Write another
        </Button>
      </motion.div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="glass-panel specular relative isolate space-y-4 overflow-hidden rounded-2xl p-6"
    >
      <div className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label
            htmlFor="contact-name"
            className="text-[10px] uppercase tracking-widest text-muted-foreground"
          >
            Name
          </Label>
          <Input
            id="contact-name"
            name="name"
            autoComplete="name"
            required
            placeholder="Commander"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label
            htmlFor="contact-email"
            className="text-[10px] uppercase tracking-widest text-muted-foreground"
          >
            Email
          </Label>
          <Input
            id="contact-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="commander@fleet.io"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      </div>

      <div className="relative z-10 space-y-1.5">
        <Label
          htmlFor="contact-message"
          className="text-[10px] uppercase tracking-widest text-muted-foreground"
        >
          Message
        </Label>
        <Textarea
          id="contact-message"
          name="message"
          required
          rows={4}
          placeholder="Tell us what you're building…"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>

      <Button
        type="submit"
        className="relative z-10 w-full gap-2 rounded-xl font-semibold tracking-wide ring-glow tactile"
      >
        <Send className="size-4" />
        Send message
      </Button>
    </form>
  );
}

export default ContactForm;
