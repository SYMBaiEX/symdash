"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { motion } from "motion/react";
import { Loader2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";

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
  const { user, loading } = useAuth();

  // Already authenticated → bounce to the destination (in an effect, never
  // during render — setState-in-render throws in React).
  useEffect(() => {
    if (user && !loading) router.replace(redirectTo);
  }, [user, loading, redirectTo, router]);

  const isSignUp = defaultMode === "signup";
  // Sign-in MUST be a plain top-level navigation (a real <a href>, NOT a client
  // fetch / Next <Link>) to the GET route handler, so WorkOS sets the PKCE
  // verifier cookie before redirecting to the hosted page — otherwise the
  // callback fails with "Auth cookie missing". See app/auth/sign-in/route.ts.
  const authHref = `${isSignUp ? "/auth/sign-up" : "/auth/sign-in"}?returnTo=${encodeURIComponent(redirectTo)}`;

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
            <h1 className="font-heading text-3xl font-bold text-glow tracking-tight text-primary">
              Space Case
            </h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-wide">
            {isSignUp
              ? "Create your command center."
              : "Run AI companies. Watch them work."}
          </p>
        </div>

        {/* Glass panel card */}
        <div className="relative glass-panel specular rounded-3xl p-7">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Primary action — WorkOS hosted page handles sign-in/sign-up.
                  Plain <a> (full navigation) so the PKCE cookie gets set. */}
              <Button
                asChild
                className="w-full font-semibold tracking-wide rounded-xl tactile ring-glow"
              >
                <a href={authHref}>
                  <Rocket className="w-4 h-4 mr-2" />
                  {isSignUp ? "Get started" : "Sign in"}
                </a>
              </Button>

              <p className="mt-4 text-center text-[11px] text-muted-foreground/60">
                Secure authentication powered by WorkOS
              </p>
            </div>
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
