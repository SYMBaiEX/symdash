"use client";

import { motion, useReducedMotion } from "motion/react";
import { Mail, MessageSquare } from "lucide-react";
import { LandingShell } from "@/components/landing/LandingShell";
import { ContactForm } from "@/components/landing/ContactForm";

// ---------------------------------------------------------------------------
// Contact us — a short contact section: a brief intro + direct details, beside
// a minimal contact form (no backend; submit opens a mailto and shows an inline
// success state). Viewport-locked by the shared LandingShell, scrolls within.
// ---------------------------------------------------------------------------

const CONTACT_EMAIL = "hello@spacecase.app";

export default function ContactPage() {
  const prefersReducedMotion = useReducedMotion();
  return (
    <LandingShell>
      <section className="mx-auto flex min-h-full w-full max-w-4xl flex-col justify-center px-6 py-12">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-2">
          {/* Left — intro + direct details */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
          >
            <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Contact us
            </p>
            <h1 className="mb-4 font-heading text-3xl font-bold tracking-tight text-glow sm:text-4xl">
              Let&rsquo;s talk.
            </h1>
            <p className="mb-7 max-w-md text-base leading-relaxed text-muted-foreground">
              Questions, a demo, or just want to swap notes on AI ops? Drop a
              line and a human will get back to you.
            </p>

            <ul className="space-y-3" aria-label="Contact channels">
              <li>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="group flex items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/25 transition-colors group-hover:bg-primary/20">
                    <Mail className="size-4 text-primary" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                      Email
                    </span>
                    <span className="block text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                      {CONTACT_EMAIL}
                    </span>
                  </span>
                </a>
              </li>
              <li className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 ring-1 ring-primary/25">
                  <MessageSquare className="size-4 text-primary" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                    Response time
                  </span>
                  <span className="block text-sm font-medium text-foreground">
                    Usually within a day
                  </span>
                </span>
              </li>
            </ul>
          </motion.div>

          {/* Right — the form */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.45 }}
          >
            <ContactForm />
          </motion.div>
        </div>
      </section>
    </LandingShell>
  );
}
