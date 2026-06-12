"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Lock, Megaphone, ArrowLeft } from "lucide-react";
import { api } from "@/convex/_generated/api";

/**
 * SignupStatusGate — wraps the sign-up form with the platform's sign-up lock.
 *
 * `users.signupStatus` is a PUBLIC query (reads appConfig only), so it resolves
 * fine for signed-out visitors. While loading (undefined) we optimistically
 * render the form — the backend still hard-enforces the lock on submit, this
 * gate just surfaces it up front instead of after a failed attempt. When locked
 * we replace the form entirely (the strongest "disabled" state) with the lock
 * notice + the global announcement, and point existing users at sign-in.
 */
export function SignupStatusGate({ children }: { children: React.ReactNode }) {
  const status = useQuery(api.users.signupStatus);

  if (!status?.signupsLocked) return <>{children}</>;

  const announcement = status.announcement?.trim() ?? "";

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-starfield px-4 py-12">
      {/* Ambient glows — mirrors the AuthForm backdrop so the swap is seamless. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-primary/12 blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-[300px] w-[400px] rounded-full bg-primary/6 blur-[100px]" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="font-heading text-3xl font-bold tracking-tight text-primary text-glow">
            Space Case
          </h1>
          <p className="mt-3 text-sm tracking-wide text-muted-foreground">
            Sign-ups are temporarily closed.
          </p>
        </div>

        <div className="glass-panel specular relative rounded-3xl p-7">
          <div className="flex flex-col items-center gap-4 text-center">
            <span
              aria-hidden
              className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30"
              style={{ boxShadow: "0 0 24px -8px var(--glow)" }}
            >
              <Lock className="size-5 text-primary" />
            </span>
            <div>
              <h2 className="font-heading text-base font-semibold text-foreground">
                New accounts are paused
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                An administrator has locked new sign-ups for now. Check back
                soon — existing accounts can still sign in.
              </p>
            </div>

            {announcement && (
              <div
                role="status"
                className="glass-inset flex w-full items-start gap-2.5 rounded-xl px-3.5 py-3 text-left"
              >
                <Megaphone
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden
                />
                <p className="min-w-0 text-xs leading-relaxed text-foreground">
                  {announcement}
                </p>
              </div>
            )}

            <Link
              href="/signin"
              className="flex items-center gap-1.5 py-2.5 px-1 -mx-1 text-sm font-medium text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Sign in to an existing account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default SignupStatusGate;
