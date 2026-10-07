"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useAuthActions,
  useConvexAuth,
} from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Rocket,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEmbeddedSiteMode } from "@/components/providers";

function safeRedirect(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/command-center";
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/Invalid credentials|InvalidAccountId/i.test(message)) {
    return "That email and password combination was not recognized.";
  }
  if (/Could not find provider|google/i.test(message)) {
    return "Google sign-in is not configured yet. Use email and password for now.";
  }
  if (/Invalid code|verification/i.test(message)) {
    return "That code is invalid or expired. Request a new code and try again.";
  }
  if (/Invalid password/i.test(message)) {
    return "Use a password with at least 8 characters.";
  }
  if (/Request ID|Server Error|Uncaught Error/i.test(message)) {
    return "Authentication failed. Please try again.";
  }
  return message || "Authentication failed. Please try again.";
}

async function postWorkOSAction(
  path: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("Authentication failed. Please try again.");
  }
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("Authentication failed. Please try again.");
  }
  if (!response.ok) {
    const message = "error" in result && typeof result.error === "string"
      ? result.error
      : "Authentication failed. Please try again.";
    throw new Error(message);
  }
  return result as Record<string, unknown>;
}

export type AuthMode = "signin" | "signup";
type AuthView = AuthMode | "verify" | "forgot" | "reset";

function subscribeToNativeShell(_onStoreChange: () => void) {
  return () => {};
}

function getNativeShellSnapshot() {
  return (
    typeof window !== "undefined" &&
    (window.symdashDesktop?.isDesktop === true ||
      window.symdashIOS?.isIOS === true)
  );
}

function getNativeShellServerSnapshot() {
  return false;
}

const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 transition-colors focus-visible:border-primary/50 focus-visible:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60";
const labelCls = "mb-1.5 block text-xs font-medium text-muted-foreground";

export function AuthForm({
  defaultMode = "signin",
  defaultView,
  workosEnabled = false,
}: {
  defaultMode?: AuthMode;
  defaultView?: AuthView;
  workosEnabled?: boolean;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirect(searchParams.get("redirectTo"));
  const resetToken = searchParams.get("token");
  const { signIn, signOut } = useAuthActions();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const embeddedSite = useEmbeddedSiteMode();
  const signupStatus = useQuery(api.users.signupStatus);

  const [view, setView] = useState<AuthView>(
    defaultView === "forgot" && resetToken
      ? "reset"
      : (defaultView ?? (defaultMode === "signup" ? "signup" : "signin")),
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [code, setCode] = useState("");
  const [pendingAuthenticationToken, setPendingAuthenticationToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const authError = searchParams.get("authError");
    if (authError === "google") {
      return "Google sign-in could not be completed. Try again or use email and password.";
    }
    if (authError === "unavailable") {
      return "Google sign-in is not configured for this deployment yet.";
    }
    if (authError === "cancelled") return "Google sign-in was cancelled.";
    return null;
  });
  const [notice, setNotice] = useState<string | null>(() =>
    searchParams.get("passwordReset") === "success"
      ? "Your password was updated. Sign in with your new password."
      : null,
  );
  const isNativeShell = useSyncExternalStore(
    subscribeToNativeShell,
    getNativeShellSnapshot,
    getNativeShellServerSnapshot,
  );

  useEffect(() => {
    const completingPasswordReset = view === "reset" && Boolean(resetToken);
    if (!isLoading && isAuthenticated && !completingPasswordReset) {
      router.replace(redirectTo);
    }
  }, [isAuthenticated, isLoading, redirectTo, resetToken, router, view]);

  const signupsLocked = signupStatus?.signupsLocked ?? false;
  const isSignUp = view === "signup";

  function changeView(next: AuthView) {
    setView(next);
    setError(null);
    setNotice(null);
    setCode("");
  }

  async function handlePassword(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      if (!isNativeShell && workosEnabled) {
        const result = await postWorkOSAction("/api/auth/workos/password", {
          flow: isSignUp ? "sign-up" : "sign-in",
          email,
          password,
          ...(isSignUp ? { firstName, lastName } : {}),
        });
        if (result.requiresVerification === true) {
          if (typeof result.pendingAuthenticationToken !== "string") {
            throw new Error("The verification step could not be started. Try again.");
          }
          setPendingAuthenticationToken(result.pendingAuthenticationToken);
          setView("verify");
          setNotice(`We sent a verification code to ${email}.`);
          return;
        }
        sessionStorage.setItem("symdash.workos.returnTo", redirectTo);
        window.location.assign(
          new URL("/auth/workos/complete", window.location.origin),
        );
        return;
      }

      const result = await signIn("password", {
        email,
        password,
        firstName,
        lastName,
        flow: isSignUp ? "signUp" : "signIn",
      });
      if (result.signingIn) {
        router.replace(redirectTo);
        return;
      }
      if (isSignUp) {
        setView("verify");
        setNotice(`We sent an 8-digit verification code to ${email}.`);
      } else {
        setError("Sign-in needs one more step. Check your email for a verification code.");
        setView("verify");
      }
    } catch (authError) {
      setError(errorMessage(authError));
    } finally {
      setPending(false);
    }
  }

  async function handleVerification(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (!isNativeShell && workosEnabled) {
        await postWorkOSAction("/api/auth/workos/verify", {
          pendingAuthenticationToken,
          code,
        });
        sessionStorage.setItem("symdash.workos.returnTo", redirectTo);
        window.location.assign(
          new URL("/auth/workos/complete", window.location.origin),
        );
        return;
      }

      const result = await signIn("password", {
        email,
        code,
        flow: "email-verification",
      });
      if (!result.signingIn) throw new Error("Invalid code");
      router.replace(redirectTo);
    } catch (authError) {
      setError(errorMessage(authError));
    } finally {
      setPending(false);
    }
  }

  async function handleResetRequest(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      if (!isNativeShell && workosEnabled) {
        await postWorkOSAction("/api/auth/workos/password-reset/request", { email });
        setView("reset");
        setNotice(`If ${email} has a SYMDash password account, a reset link is on its way.`);
        return;
      }

      await signIn("password", { email, flow: "reset" });
      setView("reset");
      setNotice(`If ${email} has a password account, an 8-digit reset code is on its way.`);
    } catch (authError) {
      // Keep password reset account enumeration-resistant.
      setView("reset");
      if (!isNativeShell && authError instanceof Error && /unavailable|try again/i.test(authError.message)) {
        setError(authError.message);
      }
      setNotice(
        isNativeShell
          ? `If ${email} has a password account, an 8-digit reset code is on its way.`
          : `If ${email} has a SYMDash password account, a reset link is on its way.`,
      );
    } finally {
      setPending(false);
    }
  }

  async function handleResetVerification(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (!isNativeShell && workosEnabled) {
        if (!resetToken) throw new Error("That reset link is invalid or expired.");
        await postWorkOSAction("/api/auth/workos/password-reset/confirm", {
          token: resetToken,
          newPassword,
        });
        await signOut();
        setNewPassword("");
        setView("signin");
        setNotice("Your password was updated. Sign in with your new password.");
        router.replace("/signin?passwordReset=success");
        return;
      }

      const result = await signIn("password", {
        email,
        code,
        newPassword,
        flow: "reset-verification",
      });
      if (!result.signingIn) throw new Error("Invalid code");
      router.replace(redirectTo);
    } catch (authError) {
      setError(errorMessage(authError));
    } finally {
      setPending(false);
    }
  }

  async function handleGoogle() {
    setPending(true);
    setError(null);
    try {
      const isNativeShell =
        window.symdashDesktop?.isDesktop === true ||
        window.symdashIOS?.isIOS === true;
      if (!isNativeShell && workosEnabled) {
        sessionStorage.setItem("symdash.workos.returnTo", redirectTo);
        window.location.assign(
          new URL(
            `/auth/workos/google?redirectTo=${encodeURIComponent(redirectTo)}`,
            window.location.origin,
          ),
        );
        return;
      }
      const googleRedirect = isNativeShell
        ? "symdash://auth/callback"
        : redirectTo;
      const result = await signIn("google", { redirectTo: googleRedirect });
      if (isNativeShell) {
        setPending(false);
        if (!result.redirect) {
          throw new Error("Google sign-in could not be started.");
        }
      }
    } catch (authError) {
      setError(errorMessage(authError));
      setPending(false);
    }
  }

  const subtitle =
    view === "verify"
      ? "Verify your email to continue."
      : view === "forgot" || view === "reset"
        ? "Securely reset your password."
        : isSignUp
          ? "Create your command center."
          : "Run AI companies. Watch them work.";

  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-starfield px-4 py-12">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-primary/12 blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-[300px] w-[400px] rounded-full bg-primary/6 blur-[100px]" />
        <div className="absolute left-0 top-1/3 h-[300px] w-[300px] rounded-full bg-accent/8 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md"
      >
        <div className="mb-8 text-center">
          <h1 className="font-heading text-3xl font-bold tracking-tight text-primary text-glow">
            SYMDash
          </h1>
          <p className="mt-3 text-sm tracking-wide text-muted-foreground">
            {subtitle}
          </p>
        </div>

        <div className="glass-panel specular relative rounded-3xl p-7">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
          ) : !isNativeShell && !workosEnabled ? (
            <InfoNote icon={Lock}>
              SYMDash sign-in is unavailable on this deployment. Please contact support.
            </InfoNote>
          ) : view === "verify" ? (
            <form onSubmit={handleVerification} className="space-y-4">
              <InfoNote icon={Mail}>
                {notice ?? `Enter the code sent to ${email}.`}
              </InfoNote>
              <Field
                id="verification-code"
                label="Verification code"
                value={code}
                onChange={setCode}
                autoComplete="one-time-code"
                inputMode="numeric"
                placeholder="123456"
                maxLength={8}
                autoFocus
                className="text-center text-lg tracking-[0.28em]"
                disabled={pending}
              />
              {error && <ErrorNote>{error}</ErrorNote>}
              <SubmitButton pending={pending}>Verify &amp; continue</SubmitButton>
              <BackButton onClick={() => changeView("signin")}>
                Back to sign in
              </BackButton>
            </form>
          ) : view === "forgot" ? (
            <form onSubmit={handleResetRequest} className="space-y-4">
              <Field
                id="reset-email"
                label="Email"
                type="email"
                value={email}
                onChange={setEmail}
                autoComplete="email"
                placeholder="you@company.com"
                autoFocus
                disabled={pending}
              />
              {error && <ErrorNote>{error}</ErrorNote>}
              <SubmitButton pending={pending}>
                {isNativeShell ? "Send reset code" : "Send reset link"}
              </SubmitButton>
              <BackButton onClick={() => changeView("signin")}>
                Back to sign in
              </BackButton>
            </form>
          ) : view === "reset" && !isNativeShell && !resetToken ? (
            <div className="space-y-4">
              <InfoNote icon={Mail}>
                {notice ?? "If that address has a SYMDash password account, a reset link is on its way."}
              </InfoNote>
              {error && <ErrorNote>{error}</ErrorNote>}
              <BackButton onClick={() => changeView("signin")}>
                Back to sign in
              </BackButton>
            </div>
          ) : view === "reset" ? (
            <form onSubmit={handleResetVerification} className="space-y-4">
              <InfoNote icon={KeyRound}>
                {notice ?? (isNativeShell
                  ? "Enter your reset code and choose a new password."
                  : "Choose a new password for your SYMDash account.")}
              </InfoNote>
              {isNativeShell && (
                <Field
                  id="reset-code"
                  label="Reset code"
                  value={code}
                  onChange={setCode}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  placeholder="123456"
                  maxLength={8}
                  autoFocus
                  className="text-center text-lg tracking-[0.28em]"
                  disabled={pending}
                />
              )}
              <Field
                id="new-password"
                label="New password"
                type="password"
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                minLength={8}
                disabled={pending}
              />
              {error && <ErrorNote>{error}</ErrorNote>}
              <SubmitButton pending={pending}>Update password</SubmitButton>
              <BackButton onClick={() => changeView("signin")}>
                Back to sign in
              </BackButton>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1 ring-1 ring-border/40">
                <ModeButton active={!isSignUp} onClick={() => changeView("signin")}>
                  Sign in
                </ModeButton>
                <ModeButton active={isSignUp} onClick={() => changeView("signup")}>
                  Create account
                </ModeButton>
              </div>

              {!isNativeShell && isSignUp && signupStatus === undefined ? (
                <div className="flex items-center justify-center py-6" role="status" aria-label="Checking account availability">
                  <Loader2 className="size-5 animate-spin text-primary" />
                </div>
              ) : isSignUp && signupsLocked && (
                <InfoNote icon={Lock}>
                  New accounts are invite-only. Sign in if you already have a
                  SYMDash account.
                </InfoNote>
              )}

              {(isNativeShell || !isSignUp || (signupStatus !== undefined && !signupsLocked)) && (
                <form onSubmit={handlePassword} className="space-y-3.5">
                  {isSignUp && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <Field
                        id="first-name"
                        label="First name"
                        value={firstName}
                        onChange={setFirstName}
                        autoComplete="given-name"
                        placeholder="Ada"
                        disabled={pending}
                      />
                      <Field
                        id="last-name"
                        label="Last name"
                        value={lastName}
                        onChange={setLastName}
                        autoComplete="family-name"
                        placeholder="Lovelace"
                        disabled={pending}
                      />
                    </div>
                  )}
                  <Field
                    id="auth-email"
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    autoComplete="email"
                    placeholder="you@company.com"
                    disabled={pending}
                  />
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="auth-password" className={labelCls}>
                        Password
                      </label>
                      {!isSignUp && (
                        <button
                          type="button"
                          onClick={() => changeView("forgot")}
                          className="mb-1.5 text-[11px] text-muted-foreground transition-colors hover:text-primary"
                        >
                          Forgot?
                        </button>
                      )}
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete={isSignUp ? "new-password" : "current-password"}
                      required
                      minLength={isSignUp ? 8 : undefined}
                      placeholder={isSignUp ? "At least 8 characters" : "Password"}
                      disabled={pending}
                      className={inputCls}
                    />
                  </div>
                  {error && <ErrorNote>{error}</ErrorNote>}
                  <SubmitButton pending={pending}>
                    <Rocket className="mr-2 size-4" />
                    {isSignUp ? "Create account" : "Sign in"}
                  </SubmitButton>
                </form>
              )}

              {(!embeddedSite && (!isSignUp || (signupStatus !== undefined && !signupsLocked))) && (
                <>
                  <div className="flex items-center gap-3 py-0.5">
                    <span className="h-px flex-1 bg-white/10" />
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60">
                      or
                    </span>
                    <span className="h-px flex-1 bg-white/10" />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full rounded-xl border-white/12 bg-white/[0.03] tactile"
                    onClick={handleGoogle}
                    disabled={pending || (!isNativeShell && !workosEnabled)}
                  >
                    <GoogleGlyph />
                    Continue with Google
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        <p className="mt-6 text-center text-xs tracking-wide text-muted-foreground/40">
          {isNativeShell
            ? "Secure sign-in with SYMDash"
            : "One secure SYMDash account"}
        </p>
      </motion.div>
    </main>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  className,
  ...props
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: React.HTMLInputTypeAttribute;
  className?: string;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "id" | "value" | "onChange" | "type"
>) {
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <input
        {...props}
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
        className={cn(inputCls, className)}
      />
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg py-2 text-[11px] uppercase tracking-widest transition-all",
        active
          ? "bg-primary/15 text-primary ring-1 ring-primary/30"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SubmitButton({
  pending,
  children,
}: {
  pending: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="submit"
      disabled={pending}
      className="w-full rounded-xl font-semibold tracking-wide tactile ring-glow"
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : children}
    </Button>
  );
}

function BackButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      {children}
    </button>
  );
}

function InfoNote({
  icon: Icon,
  children,
}: {
  icon: typeof Mail;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-primary/8 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground ring-1 ring-primary/15">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive ring-1 ring-destructive/20"
      role="alert"
    >
      {children}
    </p>
  );
}

function GoogleGlyph() {
  return (
    <svg className="mr-2 size-4" viewBox="0 0 24 24" aria-hidden>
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
  );
}
