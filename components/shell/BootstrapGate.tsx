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
  const viewer = useQuery(api.users.viewer);

  // Run bootstrap exactly once per mount.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    bootstrap({}).catch(() => {
      // Idempotent — viewer query is the source of truth.
    });
  }, [bootstrap]);

  // Redirect new users to onboarding. Done in an effect (never during render).
  const needsOnboarding =
    viewer != null &&
    viewer.profile != null &&
    !viewer.profile.onboardedAt &&
    pathname !== "/onboarding";

  useEffect(() => {
    if (needsOnboarding) router.replace("/onboarding");
  }, [needsOnboarding, router]);

  // viewer === undefined → loading; null → brief post-bootstrap gap.
  if (viewer === undefined || viewer === null) return <SpaceCaseLoader />;
  if (needsOnboarding) return <SpaceCaseLoader />;

  return <>{children}</>;
}
