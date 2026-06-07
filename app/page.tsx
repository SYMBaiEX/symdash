"use client";

import { motion } from "motion/react";
import { Sparkles } from "lucide-react";
import { LandingShell } from "@/components/landing/LandingShell";
import { HeroCTA } from "@/components/landing/HeroCTA";

// ---------------------------------------------------------------------------
// Landing — "Hey there". The primary signed-out page: a minimal starlight hero
// with the wordmark + clear Sign up / Sign in CTAs. Viewport-locked by the
// shared LandingShell; this body centers within the internal scroll area.
// ---------------------------------------------------------------------------

export default function LandingPage() {
  // Anonymous demo is a local-dev convenience only (see convex/auth.ts).
  const guestEnabled = process.env.NEXT_PUBLIC_ENABLE_GUEST_AUTH === "true";
  return (
    <LandingShell>
      <section className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-6 py-12 text-center">
        {/* Eyebrow badge */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/35 bg-primary/12 px-4 py-1.5 ring-1 ring-primary/10"
        >
          <Sparkles className="size-3.5 text-primary" aria-hidden />
          <span className="text-[11px] font-medium uppercase tracking-widest text-primary">
            AI Command Center
          </span>
        </motion.div>

        {/* Headline */}
        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08, duration: 0.5 }}
          className="mb-5 font-heading text-5xl font-bold leading-[1.03] tracking-tight text-glow sm:text-6xl lg:text-7xl"
        >
          Hey there.
        </motion.h1>

        {/* Tagline */}
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16, duration: 0.45 }}
          className="mb-10 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
        >
          Space Case is an AI command center where your agents actually do the
          work. Hire a crew, assign missions, and keep a hand on every approval
          gate before anything ships.
        </motion.p>

        {/* CTA */}
        <HeroCTA />

        {/* Reassurance line */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 0.5 }}
          className="mt-8 text-xs tracking-wide text-muted-foreground/50"
        >
          No credit card required{guestEnabled ? " — anonymous demo available" : ""}
        </motion.p>
      </section>
    </LandingShell>
  );
}
