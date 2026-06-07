"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import { Rocket, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

// ---------------------------------------------------------------------------
// HeroCTA — the auth-aware primary call-to-action for the landing hero. Signed
// out → Sign up (primary) + Sign in (outline). Signed in → Enter Command
// Center. Loading → a quiet skeleton. Mirrors the Starlight button idioms.
// ---------------------------------------------------------------------------

export function HeroCTA() {
  return (
    <>
      <AuthLoading>
        <div
          className="h-11 w-64 animate-pulse rounded-2xl bg-muted/40"
          aria-busy="true"
          aria-label="Loading"
        />
      </AuthLoading>

      <Unauthenticated>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.4 }}
          className="flex flex-col items-center gap-3 sm:flex-row"
        >
          <Button
            size="lg"
            asChild
            className="gap-2 rounded-2xl px-8 text-base font-semibold tracking-wide ring-glow tactile"
          >
            <Link href="/signup">
              <Rocket className="size-5" />
              Sign up
            </Link>
          </Button>
          <Button
            size="lg"
            variant="outline"
            asChild
            className="gap-2 rounded-2xl px-8 text-base font-semibold tracking-wide tactile"
          >
            <Link href="/signin">
              <Zap className="size-5" />
              Sign in
            </Link>
          </Button>
        </motion.div>
      </Unauthenticated>

      <Authenticated>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.4 }}
        >
          <Button
            size="lg"
            asChild
            className="gap-2 rounded-2xl px-8 text-base font-semibold tracking-wide ring-glow tactile"
          >
            <Link href="/command-center">
              <Rocket className="size-5" />
              Enter Command Center
            </Link>
          </Button>
        </motion.div>
      </Authenticated>
    </>
  );
}

export default HeroCTA;
