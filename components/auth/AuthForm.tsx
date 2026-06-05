"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Loader2, Rocket, Zap } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export function AuthForm() {
  const router = useRouter();
  const { signIn } = useAuthActions();
  const [tab, setTab] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await signIn("password", {
        email,
        password,
        flow: tab === "signup" ? "signUp" : "signIn",
      });
      router.replace("/command-center");
    } catch (err: any) {
      toast.error(err?.message ?? "Authentication failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    setDemoLoading(true);
    try {
      await signIn("anonymous");
      router.replace("/onboarding");
    } catch (err: any) {
      toast.error(err?.message ?? "Could not start demo. Please try again.");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full bg-starfield flex items-center justify-center px-4 py-12 overflow-hidden">
      {/* Ambient glow blobs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[400px] rounded-full bg-primary/10 blur-[120px]" />
        <div className="absolute bottom-0 right-0 w-[400px] h-[300px] rounded-full bg-cyan-500/8 blur-[100px]" />
        <div className="absolute top-1/3 left-0 w-[300px] h-[300px] rounded-full bg-violet-500/8 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md"
      >
        {/* Wordmark */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2 mb-3">
            <Rocket className="w-7 h-7 text-primary" strokeWidth={1.5} />
            <h1 className="font-heading text-3xl font-bold text-glow tracking-tight text-primary">
              Space Case
            </h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-wide">
            Run AI companies. Watch them work.
          </p>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-border bg-card/80 backdrop-blur-md shadow-2xl p-6">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as "signin" | "signup")}
          >
            <TabsList className="w-full mb-5 bg-muted/50">
              <TabsTrigger value="signin" className="flex-1 text-xs uppercase tracking-widest">
                Sign in
              </TabsTrigger>
              <TabsTrigger value="signup" className="flex-1 text-xs uppercase tracking-widest">
                Create account
              </TabsTrigger>
            </TabsList>

            <TabsContent value="signin" forceMount className={tab !== "signin" ? "hidden" : ""}>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="signin-email" className="text-xs uppercase tracking-widest text-muted-foreground">
                    Email
                  </Label>
                  <Input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="commander@fleet.io"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="bg-background/60 border-border/60 focus:border-primary/60 placeholder:text-muted-foreground/40"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signin-password" className="text-xs uppercase tracking-widest text-muted-foreground">
                    Password
                  </Label>
                  <Input
                    id="signin-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-background/60 border-border/60 focus:border-primary/60 placeholder:text-muted-foreground/40"
                    disabled={loading}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full font-semibold tracking-wide"
                  disabled={loading || demoLoading}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Rocket className="w-4 h-4 mr-2" />
                  )}
                  {loading ? "Signing in…" : "Sign in"}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="signup" forceMount className={tab !== "signup" ? "hidden" : ""}>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="signup-email" className="text-xs uppercase tracking-widest text-muted-foreground">
                    Email
                  </Label>
                  <Input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="commander@fleet.io"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="bg-background/60 border-border/60 focus:border-primary/60 placeholder:text-muted-foreground/40"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-password" className="text-xs uppercase tracking-widest text-muted-foreground">
                    Password
                  </Label>
                  <Input
                    id="signup-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    placeholder="••••••••"
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="bg-background/60 border-border/60 focus:border-primary/60 placeholder:text-muted-foreground/40"
                    disabled={loading}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full font-semibold tracking-wide"
                  disabled={loading || demoLoading}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Rocket className="w-4 h-4 mr-2" />
                  )}
                  {loading ? "Creating account…" : "Create account"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          <div className="my-5 flex items-center gap-3">
            <Separator className="flex-1 bg-border/40" />
            <span className="text-xs text-muted-foreground uppercase tracking-widest">or</span>
            <Separator className="flex-1 bg-border/40" />
          </div>

          {/* Demo button */}
          <Button
            variant="outline"
            className={cn(
              "w-full font-semibold tracking-wide border-cyan-500/40 text-cyan-400",
              "hover:bg-cyan-500/10 hover:border-cyan-400/60 hover:text-cyan-300",
              "transition-all duration-200"
            )}
            onClick={handleDemo}
            disabled={loading || demoLoading}
            aria-label="Explore the demo without an account"
          >
            {demoLoading ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Zap className="w-4 h-4 mr-2" />
            )}
            {demoLoading ? "Launching demo…" : "Explore the demo"}
          </Button>

          <p className="mt-3 text-center text-xs text-muted-foreground/50">
            No account needed — anonymous session
          </p>
        </div>

        {/* Footer */}
        <p className="mt-6 text-center text-xs text-muted-foreground/40 tracking-wide">
          Space Case &copy; {new Date().getFullYear()} &mdash; AI Command Center
        </p>
      </motion.div>
    </div>
  );
}
