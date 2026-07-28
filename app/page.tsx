"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Download } from "lucide-react";
import { LandingShell } from "@/components/landing/LandingShell";
import { HeroCTA } from "@/components/landing/HeroCTA";

// ---------------------------------------------------------------------------
// Landing — "Hey there". The primary signed-out page: a minimal starlight hero
// with the wordmark + clear Sign up / Sign in CTAs. Viewport-locked by the
// shared LandingShell; this body centers within the internal scroll area.
// ---------------------------------------------------------------------------

export default function LandingPage() {
  return (
    <LandingShell>
      <section className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-6 py-12 text-center">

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
          Space Case is a place for you and your friends to hang out and use AI together.
        </motion.p>

        {/* CTA */}
        <HeroCTA />

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.42, duration: 0.4 }}
          className="mt-5"
        >
          <Link
            href="/download"
            className="group inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download className="size-3.5" aria-hidden />
            Download for macOS or Windows
            <ArrowRight
              className="size-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        </motion.div>

        {/* Reassurance line */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 0.5 }}
          className="mt-5 text-xs tracking-wide text-muted-foreground/50"
        >
          No credit card required &middot; Free to start
        </motion.p>
      </section>
    </LandingShell>
  );
}
