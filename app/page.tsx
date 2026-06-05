"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import {
  Rocket,
  Zap,
  Bot,
  BadgeCheck,
  Plug,
  ChevronRight,
  Telescope,
  Sparkles,
  Anchor,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Feature data — brass/verdigris palette only
// ---------------------------------------------------------------------------

const FEATURES = [
  {
    icon: Bot,
    title: "Living AI Office",
    description:
      "Watch agents move between stations in real time — research desk, design board, listing terminal. It's not a chatbot; it's a company.",
    accent: "text-primary",
    glow: "bg-primary/15",
    ring: "ring-primary/20",
  },
  {
    icon: Zap,
    title: "Real Agent Work",
    description:
      "Agents run actual tasks: market scans, product design, SEO, fulfillment. Every step logged, every artifact yours to inspect.",
    accent: "text-accent",
    glow: "bg-accent/15",
    ring: "ring-accent/20",
  },
  {
    icon: BadgeCheck,
    title: "Approval Gates",
    description:
      "Nothing publishes without your sign-off. Gate risky actions — listings, emails, payments — behind human approval queues.",
    accent: "text-primary",
    glow: "bg-primary/10",
    ring: "ring-primary/15",
  },
  {
    icon: Plug,
    title: "Integration Library",
    description:
      "Etsy, Shopify, Stripe, Google Drive, Gmail, Printful and more. Connect once; your agents use them safely in sandbox or live.",
    accent: "text-accent",
    glow: "bg-accent/10",
    ring: "ring-accent/15",
  },
] as const;

// ---------------------------------------------------------------------------
// Auth-aware CTA (client island)
// ---------------------------------------------------------------------------

function HeroCTA() {
  return (
    <>
      <AuthLoading>
        <div className="h-12 w-64 rounded-xl bg-muted/40 animate-pulse" />
      </AuthLoading>

      <Authenticated>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.4 }}
          className="flex flex-col sm:flex-row items-center gap-3"
        >
          <Button
            size="lg"
            asChild
            className="gap-2 font-semibold tracking-wide px-8 text-base shadow-lg rounded-2xl tactile ring-glow"
          >
            <Link href="/command-center">
              <Rocket className="w-5 h-5" />
              Enter Command Center
            </Link>
          </Button>
        </motion.div>
      </Authenticated>

      <Unauthenticated>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.4 }}
          className="flex flex-col sm:flex-row items-center gap-3"
        >
          <Button
            size="lg"
            asChild
            className="gap-2 font-semibold tracking-wide px-8 text-base shadow-lg rounded-2xl tactile ring-glow"
          >
            <Link href="/signin">
              <Rocket className="w-5 h-5" />
              Start your company
            </Link>
          </Button>
          <Button
            size="lg"
            variant="outline"
            asChild
            className={cn(
              "gap-2 font-semibold tracking-wide px-8 text-base rounded-2xl tactile",
              "border-primary/40 text-primary bg-primary/8",
              "hover:bg-primary/15 hover:border-primary/60",
            )}
          >
            <Link href="/signin">
              <Zap className="w-5 h-5" />
              Explore the demo
            </Link>
          </Button>
        </motion.div>
      </Unauthenticated>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function LandingPage() {
  return (
    <div className="relative min-h-screen w-full bg-starfield overflow-hidden">
      {/* Ambient glow blobs — warm brass/verdigris only */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[900px] h-[600px] rounded-full bg-primary/10 blur-[160px]" />
        <div className="absolute top-1/3 -right-32 w-[500px] h-[500px] rounded-full bg-accent/6 blur-[120px]" />
        <div className="absolute bottom-0 left-0 w-[500px] h-[400px] rounded-full bg-primary/6 blur-[120px]" />
      </div>

      {/* Nav — brushed chrome rail */}
      <nav className="relative z-10 flex items-center justify-between px-6 py-5 max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary/15 ring-1 ring-primary/30">
            <Rocket className="w-4.5 h-4.5 text-primary" strokeWidth={1.5} />
          </div>
          <span className="font-heading text-xl font-bold text-glow text-primary tracking-tight">
            Space Case
          </span>
        </div>
        <div className="flex items-center gap-3">
          <AuthLoading>
            <div className="h-8 w-24 rounded-lg bg-muted/40 animate-pulse" />
          </AuthLoading>
          <Unauthenticated>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-xl"
            >
              <Link href="/signin">Sign in</Link>
            </Button>
            <Button size="sm" asChild className="gap-1.5 font-semibold rounded-xl tactile">
              <Link href="/signin">
                Get started
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </Button>
          </Unauthenticated>
          <Authenticated>
            <Button size="sm" asChild className="gap-1.5 font-semibold rounded-xl tactile ring-glow">
              <Link href="/command-center">
                Command Center
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </Button>
          </Authenticated>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative z-10 flex flex-col items-center text-center px-6 pt-20 pb-28 max-w-4xl mx-auto">
        {/* Eyebrow badge */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/35 bg-primary/12 px-4 py-1.5 ring-1 ring-primary/10"
        >
          <Sparkles className="w-3.5 h-3.5 text-primary" />
          <span className="text-[11px] font-medium text-primary uppercase tracking-widest">
            AI Command Center
          </span>
        </motion.div>

        {/* Cinematic wordmark */}
        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1, duration: 0.55 }}
          className="font-heading text-6xl sm:text-7xl lg:text-8xl font-bold text-glow tracking-tight leading-[1.02] mb-6"
        >
          Space&nbsp;Case
        </motion.h1>

        {/* Tagline */}
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.45 }}
          className="text-xl sm:text-2xl font-medium text-foreground/90 mb-4 max-w-2xl leading-snug"
        >
          An AI command center where your agents actually do the work.
        </motion.p>

        {/* Sub-copy */}
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.27, duration: 0.4 }}
          className="text-base text-muted-foreground max-w-xl leading-relaxed mb-10"
        >
          Run AI companies like a space-cowboy operator. Hire specialized agents,
          assign missions, watch the office hum — and keep a hand on every approval
          gate before anything ships.
        </motion.p>

        {/* CTA */}
        <HeroCTA />

        {/* Social proof hint */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.5 }}
          className="mt-8 text-xs text-muted-foreground/50 tracking-wide"
        >
          No credit card required &mdash; anonymous demo available
        </motion.p>
      </section>

      {/* Features grid — Liquid Glass panels */}
      <section className="relative z-10 px-6 pb-28 max-w-5xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45, duration: 0.5 }}
          className="mb-10 text-center"
        >
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium mb-2">
            What makes it different
          </p>
          <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight">
            Not a chatbot. A company.
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {FEATURES.map((feat, i) => {
            const Icon = feat.icon;
            return (
              <motion.div
                key={feat.title}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.55 + i * 0.08, duration: 0.4 }}
                className={cn(
                  "relative glass-panel specular rounded-2xl p-5",
                  "hover:-translate-y-0.5 hover:shadow-xl hover:ring-1 hover:ring-primary/20",
                  "transition-all duration-200 cursor-default",
                )}
              >
                {/* Icon chip */}
                <div
                  className={cn(
                    "mb-4 inline-flex items-center justify-center w-10 h-10 rounded-xl ring-1",
                    feat.glow,
                    feat.ring,
                  )}
                >
                  <Icon className={cn("w-5 h-5", feat.accent)} />
                </div>
                <h3 className={cn("font-heading text-base font-semibold mb-1.5", feat.accent)}>
                  {feat.title}
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {feat.description}
                </p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Bottom CTA strip — glass panel with brass border */}
      <section className="relative z-10 px-6 pb-20 max-w-3xl mx-auto text-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.9, duration: 0.5 }}
          className="relative glass-panel specular rounded-3xl border-primary/25 px-8 py-12"
        >
          {/* Brass anchor icon chip */}
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary/15 ring-1 ring-primary/30 mx-auto mb-5">
            <Telescope className="w-7 h-7 text-primary" />
          </div>
          <h2 className="font-heading text-2xl sm:text-3xl font-bold mb-3 tracking-tight text-glow">
            Ready to launch your first company?
          </h2>
          <p className="text-sm text-muted-foreground mb-7 max-w-sm mx-auto leading-relaxed">
            Pick an archetype, let the CEO agent draft your crew, and watch the
            operation come to life.
          </p>
          <Unauthenticated>
            <Button
              size="lg"
              asChild
              className="gap-2 font-semibold tracking-wide px-8 rounded-2xl tactile ring-glow shadow-lg"
            >
              <Link href="/signin">
                <Rocket className="w-5 h-5" />
                Launch Space Case
              </Link>
            </Button>
          </Unauthenticated>
          <Authenticated>
            <Button
              size="lg"
              asChild
              className="gap-2 font-semibold tracking-wide px-8 rounded-2xl tactile ring-glow shadow-lg"
            >
              <Link href="/command-center">
                <Rocket className="w-5 h-5" />
                Enter Command Center
              </Link>
            </Button>
          </Authenticated>

          {/* Decorative anchor — flavor */}
          <div className="absolute top-4 right-5 opacity-10">
            <Anchor className="w-8 h-8 text-primary" strokeWidth={1} />
          </div>
        </motion.div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border/20 py-6 px-6 text-center">
        <p className="text-xs text-muted-foreground/40 tracking-wide">
          Space Case &copy; {new Date().getFullYear()} &mdash; AI Command Center
          &mdash; Space cowboys welcome.
        </p>
      </footer>
    </div>
  );
}
