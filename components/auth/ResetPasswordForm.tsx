"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Loader2, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitPasswordReset } from "@/lib/auth/actions";
import { AUTH_INITIAL } from "@/lib/auth/state";

const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 transition-colors focus-visible:border-primary/50 focus-visible:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [state, action, pending] = useActionState(submitPasswordReset, AUTH_INITIAL);

  return (
    <main className="relative min-h-screen w-full bg-starfield flex items-center justify-center px-4 py-12 overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[400px] rounded-full bg-primary/12 blur-[120px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md"
      >
        <div className="mb-8 text-center">
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/25">
            <KeyRound className="size-5" />
          </span>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
            Set a new password
          </h1>
        </div>

        <div className="relative glass-panel specular rounded-3xl p-7">
          {!token ? (
            <div className="space-y-4 text-center">
              <p className="text-sm text-muted-foreground">
                This reset link is invalid or has expired.
              </p>
              <Button asChild className="w-full rounded-xl">
                <Link href="/signin">Back to sign in</Link>
              </Button>
            </div>
          ) : (
            <form action={action} className="space-y-4">
              <input type="hidden" name="token" value={token} />
              <div>
                <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  New password
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  autoFocus
                  required
                  placeholder="At least 8 characters"
                  aria-invalid={!!state.error}
                  aria-describedby={state.error ? "reset-password-error" : undefined}
                  className={inputCls}
                />
              </div>
              {state.error && (
                <p id="reset-password-error" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive ring-1 ring-destructive/20" role="alert">
                  {state.error}
                </p>
              )}
              <Button type="submit" disabled={pending} className="w-full font-semibold rounded-xl tactile ring-glow">
                {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Update password"}
              </Button>
            </form>
          )}
        </div>
      </motion.div>
    </main>
  );
}

export default ResetPasswordForm;
