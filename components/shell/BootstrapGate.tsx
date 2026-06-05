"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { motion } from "motion/react";
import * as Lucide from "lucide-react";

// ---------------------------------------------------------------------------
// Full-screen branded loader
// ---------------------------------------------------------------------------

function SpaceCaseLoader() {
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
            Space Case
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
  const pathname = usePathname();
  const router = useRouter();

  const bootstrapped = useRef(false);
  const bootstrap = useMutation(api.users.bootstrap);

  // Run bootstrap exactly once per mount
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    bootstrap({}).catch(() => {
      // Silently ignore — bootstrap is idempotent; viewer query is the source of truth
    });
  }, [bootstrap]);

  const viewer = useQuery(api.users.viewer);

  // While viewer is loading, show branded loader
  if (viewer === undefined) {
    return <SpaceCaseLoader />;
  }

  // Viewer could be null briefly after bootstrap (extremely rare), treat as loading
  if (viewer === null) {
    return <SpaceCaseLoader />;
  }

  // If profile exists but onboarding not completed, redirect to /onboarding
  const needsOnboarding =
    viewer.profile != null &&
    !viewer.profile.onboardedAt &&
    pathname !== "/onboarding";

  if (needsOnboarding) {
    // Use replace so back button doesn't loop
    router.replace("/onboarding");
    // Render nothing while navigating
    return <SpaceCaseLoader />;
  }

  return <>{children}</>;
}
