"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useSymdashSignOut } from "@/components/auth/useSymdashSignOut";
import { api } from "@/convex/_generated/api";
import { motion } from "motion/react";
import * as Lucide from "lucide-react";
import { Button } from "@/components/ui/button";

// ---------------------------------------------------------------------------
// Full-screen branded loader
// ---------------------------------------------------------------------------

function SYMDashLoader() {
  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-background">
      {/* Starfield-like subtle radial gradient overlay */}
      <div className="absolute inset-0 bg-starfield opacity-40 pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="relative flex flex-col items-center gap-5 z-10"
      >
        {/* Logo mark */}
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 border border-primary/30 ring-glow">
          <Lucide.Rocket className="h-8 w-8 text-primary" />
        </div>

        <div className="flex flex-col items-center gap-1.5 text-center">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-glow">
            SYMDash
          </h1>
          <p className="text-sm text-muted-foreground">
            Initializing your command center&hellip;
          </p>
        </div>

        {/* Animated loading dots */}
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="h-1.5 w-1.5 rounded-full bg-primary"
              animate={{ opacity: [0.3, 1, 0.3] }}
              transition={{
                duration: 1.2,
                repeat: Infinity,
                delay: i * 0.2,
                ease: "easeInOut",
              }}
            />
          ))}
        </div>
      </motion.div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BootstrapGate
// ---------------------------------------------------------------------------

export function BootstrapGate({ children }: { children: React.ReactNode }) {
  const bootstrapped = useRef(false);
  const bootstrap = useMutation(api.users.bootstrap);
  const viewer = useQuery(api.users.viewer);
  const signOut = useSymdashSignOut();
  const [bootstrapDone, setBootstrapDone] = useState(false);
  const [bootstrapError, setBootstrapError] = useState(false);

  // Convex Auth resolves directly to the stable users row; bootstrap creates
  // any missing profile/workspace records and is safe to retry.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void (async () => {
      try {
        await bootstrap({});
      } catch {
        setBootstrapError(true);
      } finally {
        setBootstrapDone(true);
      }
    })();
  }, [bootstrap]);

  if (viewer === undefined || (viewer === null && !bootstrapDone)) {
    return <SYMDashLoader />;
  }

  if (viewer === null || bootstrapError) {
    return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center bg-background px-6">
        <div className="glass-panel max-w-md rounded-3xl p-7 text-center">
          <Lucide.Satellite className="mx-auto size-8 text-primary" />
          <h1 className="mt-4 font-heading text-xl font-semibold">
            We couldn&apos;t open your command center
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Your session is valid, but the SYMDash profile bootstrap did not
            finish. Retry now or sign in again.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => window.location.reload()}>
              <Lucide.RefreshCw className="mr-2 size-4" />
              Retry
            </Button>
            <Button
              onClick={() => {
                void signOut().finally(() => window.location.assign("/signin"));
              }}
            >
              <Lucide.LogOut className="mr-2 size-4" />
              Sign in again
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
