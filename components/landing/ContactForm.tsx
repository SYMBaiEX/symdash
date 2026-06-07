"use client";

import * as React from "react";
import { motion } from "motion/react";
import { Send, CheckCircle2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// ---------------------------------------------------------------------------
// ContactForm — a minimal, self-contained contact form. There is NO backend
// (no Convex function): submit flips to a local success state. The fields are
// also composed into a mailto: link so a real send is one click away. Honors
// the Starlight glass-inset field idioms and shows a clear success state.
// ---------------------------------------------------------------------------

const CONTACT_EMAIL = "hello@spacecase.app";

export function ContactForm() {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [sent, setSent] = React.useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // No backend wired here — we open the user's mail client with the message
    // pre-filled, then show an inline success state. Fully client-side.
    const subject = encodeURIComponent(
      name ? `Space Case — message from ${name}` : "Space Case — hello",
    );
    const body = encodeURIComponent(
      `${message}\n\n— ${name || "A space cowboy"}${email ? ` (${email})` : ""}`,
    );
    if (typeof window !== "undefined") {
      window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    }
    setSent(true);
  }

  function reset() {
    setSent(false);
    setName("");
    setEmail("");
    setMessage("");
  }

  if (sent) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35 }}
        role="status"
        aria-live="polite"
        className="glass-panel specular relative isolate flex flex-col items-center overflow-hidden rounded-2xl px-6 py-9 text-center"
      >
        <span className="relative z-10 mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30 ring-glow">
          <CheckCircle2 className="size-6 text-primary" aria-hidden />
        </span>
        <h2 className="relative z-10 mb-1.5 font-heading text-lg font-semibold text-glow">
          Message away.
        </h2>
        <p className="relative z-10 mb-6 max-w-xs text-sm leading-relaxed text-muted-foreground">
          Your mail client should be opening. If not, reach us anytime at{" "}
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {CONTACT_EMAIL}
          </a>
          .
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={reset}
          className="relative z-10 gap-2 rounded-xl font-semibold tactile"
        >
          <RotateCcw className="size-4" />
          Send another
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
