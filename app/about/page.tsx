"use client";

import { motion, useReducedMotion } from "motion/react";
import { Bot, BadgeCheck, Plug, type LucideIcon } from "lucide-react";
import { LandingShell } from "@/components/landing/LandingShell";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// About us — a short, minimal statement of what Space Case is, plus three
// terse value pillars rendered as Liquid Glass tiles. Viewport-locked by the
// shared LandingShell; the body scrolls internally if it ever overflows.
// ---------------------------------------------------------------------------

const PILLARS: {
  icon: LucideIcon;
  title: string;
  body: string;
}[] = [
  {
    icon: Bot,
    title: "A living office",
    body: "Watch agents move between stations in real time. It reads less like a chatbot and more like a company you run.",
  },
  {
    icon: BadgeCheck,
    title: "You hold the keys",
    body: "Nothing ships without your sign-off. Risky actions wait behind approval gates you control.",
  },
  {
    icon: Plug,
    title: "Wired to your stack",
    body: "Connect the tools you already use. Your crew operates them safely, in sandbox or live.",
  },
];

export default function AboutPage() {
  const prefersReducedMotion = useReducedMotion();
  return (
    <LandingShell>
      <section className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-6 py-12">
        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
          animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="mb-2 text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
        >
          About us
        </motion.p>

        <motion.h1
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
          transition={{ delay: 0.06, duration: 0.5 }}
          className="mb-4 font-heading text-3xl font-bold tracking-tight text-glow sm:text-4xl"
        >
          Not a chatbot. A company.
        </motion.h1>

        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
          transition={{ delay: 0.12, duration: 0.45 }}
          className="mb-9 max-w-xl text-base leading-relaxed text-muted-foreground"
        >
          Space Case turns a roster of specialized AI agents into a deep-space
          command center you actually operate. You set the mission; the crew
          runs the work; you approve what ships. Built for space-cowboy
          operators who want real output, not another conversation.
        </motion.p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {PILLARS.map((p, i) => {
            const Icon = p.icon;
            return (
              <motion.div
                key={p.title}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                animate={prefersReducedMotion ? false : { opacity: 1, y: 0 }}
                transition={{ delay: 0.2 + i * 0.08, duration: 0.4 }}
                className={cn(
                  "glass-panel specular relative isolate overflow-hidden rounded-2xl p-5",
                  "transition-all duration-200 hover:-translate-y-0.5 hover:ring-1 hover:ring-primary/20",
                )}
              >
                <div className="relative z-10">
                  <span className="mb-3 inline-flex size-9 items-center justify-center rounded-xl bg-primary/10 ring-1 ring-primary/25">
                    <Icon className="size-4.5 text-primary" aria-hidden />
                  </span>
                  <h2 className="mb-1.5 font-heading text-sm font-semibold text-foreground">
                    {p.title}
                  </h2>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    {p.body}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>
    </LandingShell>
  );
}
