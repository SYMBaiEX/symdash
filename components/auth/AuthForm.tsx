"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { motion } from "motion/react";
import { Loader2, Rocket, Mail, ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  passwordSignIn,
  passwordSignUp,
  verifyEmail,
  requestPasswordReset,
} from "@/lib/auth/actions";
import { AUTH_INITIAL } from "@/lib/auth/state";

function safeRedirect(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/command-center";
}

export type AuthMode = "signin" | "signup";

const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 transition-colors focus-visible:border-primary/50 focus-visible:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";
const labelCls = "mb-1.5 block text-xs font-medium text-muted-foreground";

export function AuthForm({ defaultMode = "signin" }: { defaultMode?: AuthMode } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirect(searchParams.get("redirectTo"));
  const justReset = searchParams.get("reset") === "1";
  const { user, loading } = useAuth();

  const [view, setView] = useState<"signin" | "signup" | "forgot">(
    defaultMode === "signup" ? "signup" : "signin",
  );

  const [signInState, signInAction, signInPending] = useActionState(passwordSignIn, AUTH_INITIAL);
  const [signUpState, signUpAction, signUpPending] = useActionState(passwordSignUp, AUTH_INITIAL);
  const [verifyState, verifyAction, verifyPending] = useActionState(verifyEmail, AUTH_INITIAL);
  const [forgotState, forgotAction, forgotPending] = useActionState(requestPasswordReset, AUTH_INITIAL);

  // Already authenticated → bounce to destination (effect, never during render).
  useEffect(() => {
    if (user && !loading) router.replace(redirectTo);
  }, [user, loading, redirectTo, router]);

  const pendingVerify = signInState.verify ?? signUpState.verify ?? verifyState.verify;
  // Straight to Google's consent screen (no hosted AuthKit selector). See
  // app/auth/google/route.ts.
  const googleHref = `/auth/google?returnTo=${encodeURIComponent(redirectTo)}`;
  const isSignUp = view === "signup";
  const authError = isSignUp ? signUpState.error : signInState.error;

  return (
    <main className="relative min-h-screen w-full bg-starfield flex items-center justify-center px-4 py-12 overflow-hidden">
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
        <div className="mb-8 text-center">
          <h1 className="font-heading text-3xl font-bold text-glow tracking-tight text-primary">
            Space Case
          </h1>
          <p className="mt-3 text-sm text-muted-foreground tracking-wide">
            {pendingVerify
              ? "Verify your email to continue."
              : view === "forgot"
                ? "Reset your password."
                : isSignUp
                  ? "Create your command center."
                  : "Run AI companies. Watch them work."}
          </p>
        </div>

        <div className="relative glass-panel specular rounded-3xl p-7">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : pendingVerify ? (
            // ---- Email verification (code) ----
            <form action={verifyAction} className="space-y-4">
              <input type="hidden" name="pendingAuthenticationToken" value={pendingVerify.pendingAuthenticationToken} />
              <input type="hidden" name="email" value={pendingVerify.email} />
              <div className="flex items-center gap-2 rounded-xl bg-primary/8 px-3 py-2.5 text-xs text-muted-foreground ring-1 ring-primary/15">
                <Mail className="size-4 shrink-0 text-primary" aria-hidden />
                <span>
                  We emailed a code to <span className="font-medium text-foreground">{pendingVerify.email}</span>.
                </span>
              </div>
              <div>
                <label htmlFor="code" className={labelCls}>Verification code</label>
                <input
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  placeholder="123456"
                  aria-invalid={!!verifyState.error}
                  aria-describedby={verifyState.error ? "verification-code-error" : undefined}
                  className={cn(inputCls, "text-center text-lg tracking-[0.3em]")}
                />
              </div>
              {verifyState.error && <ErrorNote id="verification-code-error">{verifyState.error}</ErrorNote>}
              <SubmitButton pending={verifyPending}>Verify &amp; continue</SubmitButton>
            </form>
          ) : view === "forgot" ? (
            // ---- Forgot password ----
            <form action={forgotAction} className="space-y-4">
              <div>
                <label htmlFor="fp-email" className={labelCls}>Email</label>
                <input
                  id="fp-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="you@company.com"
                  aria-invalid={!!forgotState.error}
                  aria-describedby={forgotState.error ? "forgot-password-error" : undefined}
                  className={inputCls}
                />
              </div>
              {forgotState.error && <ErrorNote id="forgot-password-error">{forgotState.error}</ErrorNote>}
              {forgotState.notice ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300 ring-1 ring-emerald-500/20">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                  {forgotState.notice}
                </div>
              ) : (
                <SubmitButton pending={forgotPending}>Send reset link</SubmitButton>
              )}
              <button type="button" onClick={() => setView("signin")} className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
                <ArrowLeft className="size-3.5" /> Back to sign in
              </button>
            </form>
          ) : (
            // ---- Sign in / Sign up ----
            <div className="space-y-4">
              <form action={isSignUp ? signUpAction : signInAction} className="space-y-3.5">
                {isSignUp && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="firstName" className={labelCls}>First name</label>
                      <input id="firstName" name="firstName" autoComplete="given-name" placeholder="Ada" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="lastName" className={labelCls}>Last name</label>
                      <input id="lastName" name="lastName" autoComplete="family-name" placeholder="Lovelace" className={inputCls} />
                    </div>
                  </div>
                )}
                <div>
                  <label htmlFor="email" className={labelCls}>Email</label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@company.com"
                    aria-invalid={!!authError}
                    aria-describedby={authError ? "auth-form-error" : undefined}
                    className={inputCls}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="password" className={labelCls}>Password</label>
                    {!isSignUp && (
                      <button type="button" onClick={() => setView("forgot")} className="mb-1.5 text-[11px] text-muted-foreground transition-colors hover:text-primary">
                        Forgot?
                      </button>
                    )}
                  </div>
                  <input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    required
                    placeholder={isSignUp ? "At least 8 characters" : "Password"}
                    aria-invalid={!!authError}
                    aria-describedby={authError ? "auth-form-error" : undefined}
                    className={inputCls}
                  />
                </div>
                {justReset && !isSignUp && (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 ring-1 ring-emerald-500/20">
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden /> Password updated — sign in below.
                  </div>
                )}
                {authError && (
                  <ErrorNote id="auth-form-error">{authError}</ErrorNote>
                )}
                <SubmitButton pending={isSignUp ? signUpPending : signInPending}>
                  <Rocket className="w-4 h-4 mr-2" />
                  {isSignUp ? "Create account" : "Sign in"}
                </SubmitButton>
              </form>

              <div className="flex items-center gap-3 py-0.5">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60">or</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>

              <Button asChild variant="outline" className="w-full rounded-xl border-white/12 bg-white/[0.03] tactile">
                <a href={googleHref}>
                  <GoogleGlyph /> Continue with Google
                </a>
              </Button>

              <p className="pt-1 text-center text-xs text-muted-foreground">
                {isSignUp ? "Already have an account?" : "New to Space Case?"}{" "}
                <button
                  type="button"
                  onClick={() => setView(isSignUp ? "signin" : "signup")}
                  className="font-medium text-primary transition-colors hover:underline"
                >
                  {isSignUp ? "Sign in" : "Create one"}
                </button>
              </p>
            </div>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground/40 tracking-wide">
          Secure authentication powered by WorkOS
        </p>
      </motion.div>
    </main>
  );
}

function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={pending} className="w-full font-semibold tracking-wide rounded-xl tactile ring-glow">
      {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </Button>
  );
}

function ErrorNote({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <p id={id} className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive ring-1 ring-destructive/20" role="alert">
      {children}
    </p>
  );
}

function GoogleGlyph() {
  return (
    <svg className="mr-2 size-4" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
    </svg>
  );
}
