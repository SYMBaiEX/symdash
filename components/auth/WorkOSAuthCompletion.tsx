"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  useAuthActions,
  useConvexAuth,
} from "@convex-dev/auth/react";
import {
  useAccessToken,
  useAuth as useWorkOSAuth,
} from "@workos-inc/authkit-nextjs/components";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const RETURN_TO_KEY = "symdash.workos.returnTo";

function getSafeReturnPath(): string {
  const fallback = "/command-center";
  try {
    const value = sessionStorage.getItem(RETURN_TO_KEY);
    if (!value) return fallback;
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin
      ? `${url.pathname}${url.search}${url.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/sign-ups are currently disabled/i.test(message)) {
    return "New accounts require an invitation. Sign in with an existing SYMDash account or contact an administrator.";
  }
  return "We couldn't connect this WorkOS account to SYMDash. Try again or use your existing email and password.";
}

export function WorkOSAuthCompletion({
  enabled,
}: {
  enabled: boolean;
}) {
  if (!enabled) {
    return (
      <CompletionCard
        title="WorkOS sign-in is unavailable"
        description="This deployment has not been configured for WorkOS sign-in."
      />
    );
  }
  return <WorkOSAuthCompletionFlow />;
}

function WorkOSAuthCompletionFlow() {
  const router = useRouter();
  const { user, loading: workosLoading } = useWorkOSAuth();
  const { getAccessToken } = useAccessToken();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn } = useAuthActions();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading || workosLoading || started.current) return;
    if (!user) {
      setError("The WorkOS session could not be found. Please start again.");
      return;
    }

    started.current = true;
    void (async () => {
      if (!isAuthenticated) {
        const accessToken = await getAccessToken();
        if (!accessToken) throw new Error("WorkOS access token was unavailable");
        const result = await signIn("workos", { accessToken });
        if (!result.signingIn) {
          throw new Error("SYMDash did not accept the WorkOS session");
        }
      }

      const returnPath = getSafeReturnPath();
      sessionStorage.removeItem(RETURN_TO_KEY);
      router.replace(returnPath);
      router.refresh();
    })().catch((cause: unknown) => {
      setError(friendlyError(cause));
      started.current = false;
    });
  }, [getAccessToken, isAuthenticated, isLoading, router, signIn, user, workosLoading]);

  return (
    <CompletionCard
      title={error ? "We couldn't finish sign-in" : "Connecting your account"}
      description={
        error ?? "Verifying your WorkOS session with SYMDash. This should only take a moment."
      }
      error={Boolean(error)}
    >
      {error ? (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button asChild variant="outline" className="rounded-xl">
            <Link href="/signin">
              <ArrowLeft className="mr-2 size-4" />
              Back to sign in
            </Link>
          </Button>
          <Button
            className="rounded-xl"
            onClick={() => window.location.assign("/auth/workos/sign-in")}
          >
            Try WorkOS again
          </Button>
        </div>
      ) : (
        <div className="mt-5 flex justify-center" role="status" aria-live="polite">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      )}
    </CompletionCard>
  );
}

function CompletionCard({
  title,
  description,
  error = false,
  children,
}: {
  title: string;
  description: string;
  error?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-starfield px-4 py-12">
      <section className="glass-panel relative z-10 w-full max-w-md rounded-3xl p-8 text-center">
        <span
          aria-hidden
          className={`mx-auto flex size-12 items-center justify-center rounded-2xl border ${
            error
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-primary/30 bg-primary/10 text-primary"
          }`}
        >
          <ShieldCheck className="size-6" />
        </span>
        <h1 className="mt-5 font-heading text-2xl font-semibold text-foreground">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
        {children}
      </section>
    </main>
  );
}
