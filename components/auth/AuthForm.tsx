"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Loader2, Rocket, Zap, Lock } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

/** Only honor same-origin path redirects (defends against open-redirect). */
function safeRedirect(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/command-center";
}

/** Which auth flow the form opens on. Routed: /signin → "signin", /signup → "signup". */
export type AuthMode = "signin" | "signup";

export function AuthForm({ defaultMode = "signin" }: { defaultMode?: AuthMode } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirect(searchParams.get("redirectTo"));
  const { signIn } = useAuthActions();
  const [tab, setTab] = useState<AuthMode>(defaultMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const signupStatus = useQuery(api.users.signupStatus);
  const signupsLocked = signupStatus?.signupsLocked ?? false;

  // Anonymous "Explore the demo" sign-in is a local-dev convenience only —
  // shown only when NEXT_PUBLIC_ENABLE_GUEST_AUTH=true (unset in production).
  // Must stay in sync with the backend ENABLE_GUEST_AUTH flag (convex/auth.ts).
  const guestEnabled = process.env.NEXT_PUBLIC_ENABLE_GUEST_AUTH === "true";

  async function handleGoogle() {
    setGoogleLoading(true);
    try {
      // OAuth redirect flow — Convex Auth sends the browser to Google and
      // returns to `redirectTo`. Existing accounts with the same (verified)
      // email are linked automatically (see convex/auth.ts createOrUpdateUser).
      await signIn("google", { redirectTo });
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Google sign-in is unavailable. Try again.");
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (tab === "signup" && signupsLocked) {
      toast.error("Sign-ups are currently disabled.");
      return;
    }
    setLoading(true);
    try {
      await signIn("password", {
        email,
        password,
        flow: tab === "signup" ? "signUp" : "signIn",
      });
      router.replace(redirectTo);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Authentication failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    if (signupsLocked) {
      toast.error("Demo access is currently disabled.");
      return;
    }
    setDemoLoading(true);
    try {
      await signIn("anonymous");
      router.replace(redirectTo);
    } catch (err) {
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ?? "Could not start demo. Please try again.");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full bg-starfield flex items-center justify-center px-4 py-12 overflow-hidden">
      {/* Ambient glow blobs — cool starlight tones */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[400px] rounded-full bg-primary/12 blur-[120px]" />
        <div className="absolute bottom-0 right-0 w-[400px] h-[300px] rounded-full bg-primary/6 blur-[100px]" />
        <div className="absolute top-1/3 left-0 w-[300px] h-[300px] rounded-full bg-accent/8 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md"
      >
        {/* Wordmark */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2.5 mb-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/15 ring-1 ring-primary/30">
              <Rocket className="w-5 h-5 text-primary" strokeWidth={1.5} />
            </div>
            <h1 className="font-heading text-3xl font-bold text-glow tracking-tight text-primary">
              Space Case
            </h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-wide">
            {tab === "signup"
              ? "Create your command center."
              : "Run AI companies. Watch them work."}
          </p>
        </div>

        {/* Glass panel card */}
        <div className="relative glass-panel specular rounded-3xl p-7">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as "signin" | "signup")}
          >
            {/* Segmented tab bar */}
            <TabsList className="w-full mb-6 bg-muted/60 rounded-xl ring-1 ring-border/40 p-1 h-auto">
              <TabsTrigger
                value="signin"
                className="flex-1 text-[11px] uppercase tracking-widest rounded-lg data-[state=active]:bg-primary/15 data-[state=active]:text-primary data-[state=active]:ring-1 data-[state=active]:ring-primary/30 py-2 transition-all duration-200"
              >
                Sign in
              </TabsTrigger>
              <TabsTrigger
                value="signup"
                disabled={signupsLocked}
                className="flex-1 inline-flex items-center justify-center gap-1.5 text-[11px] uppercase tracking-widest rounded-lg data-[state=active]:bg-primary/15 data-[state=active]:text-primary data-[state=active]:ring-1 data-[state=active]:ring-primary/30 py-2 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {signupsLocked && <Lock className="h-3 w-3" aria-hidden />}
                Create account
              </TabsTrigger>
            </TabsList>

            <TabsContent value="signin" forceMount className={tab !== "signin" ? "hidden" : ""}>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="signin-email" className="text-[10px] uppercase tracking-widest text-muted-foreground">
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
                    className="glass-inset rounded-xl border-border/50 focus:border-primary/60 focus:ring-primary/20 placeholder:text-muted-foreground/40 bg-transparent"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signin-password" className="text-[10px] uppercase tracking-widest text-muted-foreground">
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
                    className="glass-inset rounded-xl border-border/50 focus:border-primary/60 focus:ring-primary/20 placeholder:text-muted-foreground/40 bg-transparent"
                    disabled={loading}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full font-semibold tracking-wide rounded-xl tactile ring-glow mt-1"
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
                {signupsLocked && (
                  <div className="flex items-start gap-2 rounded-xl border border-border/50 bg-muted/30 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                    <span>
                      New sign-ups are currently disabled by an administrator.
                      Ask an admin for an invite, then sign in.
                    </span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="signup-email" className="text-[10px] uppercase tracking-widest text-muted-foreground">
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
                    className="glass-inset rounded-xl border-border/50 focus:border-primary/60 focus:ring-primary/20 placeholder:text-muted-foreground/40 bg-transparent"
                    disabled={loading}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="signup-password" className="text-[10px] uppercase tracking-widest text-muted-foreground">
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
                    className="glass-inset rounded-xl border-border/50 focus:border-primary/60 focus:ring-primary/20 placeholder:text-muted-foreground/40 bg-transparent"
                    disabled={loading}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full font-semibold tracking-wide rounded-xl tactile ring-glow mt-1"
                  disabled={loading || demoLoading || signupsLocked}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : signupsLocked ? (
                    <Lock className="w-4 h-4 mr-2" />
                  ) : (
                    <Rocket className="w-4 h-4 mr-2" />
                  )}
                  {loading
                    ? "Creating account…"
                    : signupsLocked
                      ? "Sign-ups disabled"
                      : "Create account"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          {/* Continue with Google — OAuth; links to an existing same-email account */}
          <Button
            type="button"
            variant="outline"
            className={cn(
              "mt-5 w-full font-semibold tracking-wide rounded-xl tactile",
              "border-border/60 bg-background/40 hover:bg-muted/40",
              "transition-all duration-200",
            )}
            onClick={handleGoogle}
            disabled={loading || demoLoading || googleLoading}
            aria-label="Continue with Google"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24" aria-hidden focusable="false">
                <path
                  fill="#4285F4"
                  d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.57-5.17 3.57-8.87Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.96-1.08 7.95-2.91l-3.88-3.01c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.11A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.28a7.2 7.2 0 0 1 0-4.56V6.61H1.29a12 12 0 0 0 0 10.78l3.98-3.11Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.43-3.43A11.95 11.95 0 0 0 12 0 12 12 0 0 0 1.29 6.61l3.98 3.11C6.22 6.86 8.87 4.75 12 4.75Z"
                />
              </svg>
            )}
            {googleLoading ? "Redirecting…" : "Continue with Google"}
          </Button>

          {/* Demo / guest sign-in — LOCAL DEV ONLY (gated by the flag). */}
          {guestEnabled && (
            <>
              <div className="my-5 flex items-center gap-3">
                <Separator className="flex-1 bg-border/30" />
                <span className="text-[10px] text-muted-foreground uppercase tracking-widest">or</span>
                <Separator className="flex-1 bg-border/30" />
              </div>

              {/* Demo button — starlight accent, prominent */}
              <Button
                variant="outline"
                className={cn(
                  "w-full font-semibold tracking-wide rounded-xl tactile",
                  "border-primary/40 text-primary bg-primary/8",
                  "hover:bg-primary/15 hover:border-primary/60 ring-glow",
                  "transition-all duration-200"
                )}
                onClick={handleDemo}
                disabled={loading || demoLoading || signupsLocked}
                aria-label="Explore the demo without an account"
              >
                {demoLoading ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : signupsLocked ? (
                  <Lock className="w-4 h-4 mr-2" />
                ) : (
                  <Zap className="w-4 h-4 mr-2" />
                )}
                {demoLoading
                  ? "Launching demo…"
                  : signupsLocked
                    ? "Demo disabled"
                    : "Explore the demo"}
              </Button>

              <p className="mt-3 text-center text-[11px] text-muted-foreground/50">
                {signupsLocked
                  ? "Sign-ups are currently disabled"
                  : "No account needed — anonymous session"}
              </p>
            </>
          )}
        </div>

        {/* Footer */}
        <p className="mt-6 text-center text-xs text-muted-foreground/40 tracking-wide">
          Space Case &copy; {new Date().getFullYear()} &mdash; AI Command Center
        </p>
      </motion.div>
    </div>
  );
}
