"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { Rocket, Compass, Loader2, Sparkles, Star, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CreateCompanyWizard } from "@/components/company/CreateCompanyWizard";

// ---------------------------------------------------------------------------
// Path card
// ---------------------------------------------------------------------------

interface PathCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  cta: string;
  accent: string;
  glowBg: string;
  borderAccent: string;
  onClick: () => void;
  disabled?: boolean;
}

function PathCard({
  icon,
  title,
  description,
  cta,
  accent,
  glowBg,
  borderAccent,
  onClick,
  disabled,
}: PathCardProps) {
  return (
    <motion.button
      whileHover={{ scale: 1.015 }}
      whileTap={{ scale: 0.985 }}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group relative flex flex-col items-start gap-4 rounded-2xl border p-6 text-left",
        "transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
        "bg-card/70 backdrop-blur-sm hover:bg-card/90",
        borderAccent,
        "hover:shadow-lg",
      )}
    >
      {/* Icon */}
      <div
        className={cn(
          "flex h-12 w-12 items-center justify-center rounded-xl",
          glowBg,
        )}
      >
        {icon}
      </div>

      {/* Text */}
      <div className="flex flex-col gap-1.5">
        <h3 className={cn("font-heading text-lg font-bold tracking-tight", accent)}>
          {title}
        </h3>
        <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
      </div>

      {/* CTA */}
      <div
        className={cn(
          "mt-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold uppercase tracking-widest",
          glowBg,
          accent,
        )}
      >
        {cta}
      </div>
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function OnboardingPage() {
  const router = useRouter();

  // Fetch viewer — may be undefined (loading) or null (not found)
  const viewer = useQuery(api.users.viewer);
  const bootstrap = useMutation(api.users.bootstrap);
  const completeOnboarding = useMutation(api.users.completeOnboarding);

  const [bootstrapping, setBootstrapping] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<Id<"workspaces"> | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [exploring, setExploring] = useState(false);

  // Bootstrap if viewer exists but has no active workspace
  useEffect(() => {
    if (viewer === undefined) return; // still loading

    if (viewer?.activeWorkspaceId) {
      setActiveWorkspaceId(viewer.activeWorkspaceId);
      return;
    }

    // Viewer loaded but no workspace — bootstrap
    if (viewer !== null && !viewer.activeWorkspaceId && !bootstrapping) {
      setBootstrapping(true);
      bootstrap()
        .then((result) => {
          // result may return a workspaceId or viewer is refetched reactively
          // Either way, the viewer query will update
        })
        .catch((err) => {
          toast.error("Could not initialize workspace", {
            description: err instanceof Error ? err.message : String(err),
          });
        })
        .finally(() => setBootstrapping(false));
    }
  }, [viewer, bootstrap, bootstrapping]);

  // Once viewer updates with an activeWorkspaceId, capture it
  useEffect(() => {
    if (viewer?.activeWorkspaceId) {
      setActiveWorkspaceId(viewer.activeWorkspaceId);
    }
  }, [viewer]);

  // Handler: company created — complete onboarding and navigate
  async function handleCompanyCreated(companyId: Id<"companies">) {
    try {
      await completeOnboarding();
    } catch {
      // Non-fatal; proceed to company page anyway
    }
    router.push(`/company/${companyId}`);
  }

  // Handler: explore without creating
  async function handleExplore() {
    setExploring(true);
    try {
      await completeOnboarding();
    } catch {
      // Non-fatal
    }
    router.push("/command-center");
  }

  // Loading state — viewer not yet fetched or bootstrapping
  const isLoading = viewer === undefined || bootstrapping || (viewer !== null && !viewer.activeWorkspaceId && !activeWorkspaceId);

  return (
    <div className="relative min-h-screen w-full bg-starfield flex flex-col items-center justify-center px-4 py-12 overflow-hidden">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] rounded-full bg-primary/8 blur-[140px]" />
        <div className="absolute bottom-0 right-0 w-[400px] h-[350px] rounded-full bg-cyan-500/6 blur-[100px]" />
        <div className="absolute top-1/2 left-0 w-[300px] h-[300px] rounded-full bg-violet-500/6 blur-[100px]" />
      </div>

      <AnimatePresence mode="wait">
        {isLoading ? (
          /* Loading skeleton */
          <motion.div
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10 w-full max-w-xl flex flex-col items-center gap-6"
          >
            <div className="flex items-center gap-2 mb-2">
              <Loader2 className="w-5 h-5 text-primary animate-spin" />
              <span className="text-sm text-muted-foreground tracking-wide">
                Initializing your command deck&hellip;
              </span>
            </div>
            <div className="w-full flex flex-col gap-3">
              <Skeleton className="h-40 w-full rounded-2xl" />
              <Skeleton className="h-40 w-full rounded-2xl" />
            </div>
          </motion.div>
        ) : (
          /* Welcome content */
          <motion.div
            key="content"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="relative z-10 w-full max-w-xl flex flex-col items-center gap-8"
          >
            {/* Header */}
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="flex items-center gap-2 mb-1">
                <Rocket className="w-7 h-7 text-primary" strokeWidth={1.5} />
                <span className="font-heading text-2xl font-bold text-glow text-primary tracking-tight">
                  Space Case
                </span>
              </div>

              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 mb-1">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span className="text-xs font-medium text-primary uppercase tracking-widest">
                  Welcome aboard, Commander
                </span>
              </div>

              <h1 className="font-heading text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
                Choose your mission
              </h1>
              <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
                You&apos;re one step away from running your first AI company. Launch a
                company now or explore the command center first.
              </p>
            </div>

            {/* Path cards */}
            <div className="w-full flex flex-col gap-3">
              <PathCard
                icon={<Rocket className="w-6 h-6 text-primary" />}
                title="Create your first company"
                description="Pick an archetype, name your company, and let the CEO agent draft your crew. Missions spin up automatically."
                cta="Launch the wizard"
                accent="text-primary"
                glowBg="bg-primary/10"
                borderAccent="border-primary/30 hover:border-primary/60"
                onClick={() => setWizardOpen(true)}
                disabled={!activeWorkspaceId}
              />

              <PathCard
                icon={<Compass className="w-6 h-6 text-cyan-400" />}
                title="Explore the command center"
                description="Browse the UI, see what's possible, and create a company whenever you're ready."
                cta="Explore first"
                accent="text-cyan-400"
                glowBg="bg-cyan-500/10"
                borderAccent="border-cyan-500/20 hover:border-cyan-500/50"
                onClick={handleExplore}
                disabled={exploring}
              />
            </div>

            {/* Flavor copy */}
            <div className="flex items-center gap-6 text-[11px] text-muted-foreground/50 uppercase tracking-widest">
              <span className="flex items-center gap-1.5">
                <Star className="w-3 h-3" />
                Space cowboys welcome
              </span>
              <span className="flex items-center gap-1.5">
                <Zap className="w-3 h-3" />
                Agents do the work
              </span>
            </div>

            {/* Loading spinner while exploring */}
            {exploring && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                Heading to the command deck&hellip;
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Wizard — only mount when we have a workspaceId */}
      {activeWorkspaceId && (
        <CreateCompanyWizard
          workspaceId={activeWorkspaceId}
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          onCreated={handleCompanyCreated}
        />
      )}
    </div>
  );
}
